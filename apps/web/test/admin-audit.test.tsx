// Administración en H6-privacidad: «Ver datos sensibles» e historial en la ficha (RF-810, RF-809, INV-19) y el registro de accesos
// (RF-813, D-P7, D-AL1). El servidor decide y registra; aquí se prueba lo que la web pide, lo que enseña y que no guarda nada sensible.
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { es, fr } from '@onway/i18n';
import { admin, apiError, json, renderApp, sessionServer, type Call } from './support';

const LANGUAGES = [
  ['es', es],
  ['fr', fr],
] as const;
type Text = typeof es;

const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RESCUER = idOf(2);
const paged = (items: unknown[], extra: Record<string, unknown> = {}) => ({ items, page: 1, pageSize: 20, total: items.length, ...extra });

const detail = (overrides: Record<string, unknown> = {}) => ({
  userId: RESCUER,
  displayName: 'Persona Ficticia 2',
  email: 'persona2@example.org',
  role: 'rescuer',
  accountStatus: 'active',
  lastLoginAt: null,
  profileStatus: 'complete',
  hasMissionsAsResponsible: 0,
  phone: '+34 600 000 002',
  skills: [],
  teams: [],
  createdAt: '2026-10-01T08:00:00+01:00',
  ...overrides,
});
const SENSITIVE = {
  userId: RESCUER,
  document: { type: 'dni', number: '00000002W' },
  address: { street: 'Calle Inventada', number: '3', postalCode: '22700', locality: 'Jaca', province: 'Huesca', country: 'ES' },
};
const auditItem = (id: number, action: string, overrides: Record<string, unknown> = {}) => ({
  id,
  occurredAt: '2026-12-01T10:00:00+01:00',
  action,
  actor: { id: idOf(1), displayName: 'Administración Ficticia' },
  subject: { id: RESCUER, displayName: 'Persona Ficticia 2' },
  ...overrides,
});

type Handler = (call: Call) => Response | Promise<Response>;

function setup(language: 'es' | 'fr', route: string, extra: Record<string, Handler> = {}) {
  const { api } = sessionServer(
    { user: { ...admin(), locale: language } },
    {
      'GET /admin/signup-requests': () => json(200, paged([])),
      'GET /admin/users': () => json(200, paged([])),
      'GET /admin/invite-code': () => json(200, { code: 'K7QM-X2PD-9WTR-HC4N', rotatedAt: '2026-10-30T08:00:00+00:00' }),
      [`GET /admin/users/${RESCUER}`]: () => json(200, detail()),
      [`GET /admin/users/${RESCUER}/history`]: () => json(200, paged([])),
      'GET /admin/audit-log': () => json(200, paged([])),
      ...extra,
    },
  );
  window.localStorage.setItem('onway.locale', language);
  const view = renderApp({ route, fetch: api.fetch, language });
  const calls = (method: string, path: string) => api.calls.filter((call) => call.method === method && call.path === path);
  return { ...view, api, calls };
}

describe.each(LANGUAGES)('administración: datos sensibles e historial en la ficha (%s)', (language, text: Text) => {
  const S = text.admin.sensitive;
  const route = `/admin/users/${RESCUER}`;

  it('«Ver datos sensibles» avisa del registro, con el foco en Cancelar; cancelar no pide nada', async () => {
    const { user, calls } = setup(language, route);
    await user.click(await screen.findByRole('button', { name: S.show }));
    const dialog = await screen.findByRole('dialog', { name: S.dialogTitle.replace('{{name}}', 'Persona Ficticia 2') });
    expect(within(dialog).getByText(S.dialogBody)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: S.cancel }));
    await user.click(within(dialog).getByRole('button', { name: S.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls('POST', `/admin/users/${RESCUER}/sensitive`)).toHaveLength(0);
  });

  it('al confirmar enseña documento y dirección; al cerrar se descartan y volver a verlos es otra consulta registrada', async () => {
    const { user, calls } = setup(language, route, { [`POST /admin/users/${RESCUER}/sensitive`]: () => json(200, SENSITIVE) });
    for (const round of [1, 2]) {
      await user.click(await screen.findByRole('button', { name: S.show }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).queryByText(/00000002W/)).toBeNull();
      await user.click(within(dialog).getByRole('button', { name: S.confirm }));
      expect(await within(dialog).findByText(/00000002W/)).toBeTruthy();
      expect(within(dialog).getByText(/Calle Inventada 3, 22700 Jaca, Huesca/)).toBeTruthy();
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: S.close }));
      // La primera vez se cierra con el botón; la segunda, con Escape desde el foco que dejó la respuesta.
      if (round === 1) await user.click(within(dialog).getByRole('button', { name: S.close }));
      else await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.body.textContent).not.toContain('00000002W');
      expect(calls('POST', `/admin/users/${RESCUER}/sensitive`)).toHaveLength(round);
    }
  });

  it('sin perfil que consultar (NOT_FOUND) lo dice y solo ofrece cerrar', async () => {
    const { user } = setup(language, route, { [`POST /admin/users/${RESCUER}/sensitive`]: () => apiError(404, 'NOT_FOUND') });
    await user.click(await screen.findByRole('button', { name: S.show }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: S.confirm }));
    expect(await within(dialog).findByText(S.notAvailable)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: S.confirm })).toBeNull();
  });

  it('el historial de misiones del rescatista; un coordinador no tiene ni datos sensibles ni historial', async () => {
    const mission = {
      missionId: idOf(500),
      missionName: 'Simulacro ficticio · Maladeta',
      targetLabel: null,
      activatedAt: '2026-10-01T08:00:00.000Z',
      closedAt: '2026-10-02T18:00:00.000Z',
      team: null,
    };
    const first = setup(language, route, { [`GET /admin/users/${RESCUER}/history`]: () => json(200, paged([mission])) });
    const history = await screen.findByRole('region', { name: text.admin.history.title });
    expect(await within(history).findByText(mission.missionName)).toBeTruthy();
    first.unmount();

    setup(language, route, { [`GET /admin/users/${RESCUER}`]: () => json(200, detail({ role: 'coordinator' })) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Persona Ficticia 2' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: S.show })).toBeNull();
    expect(screen.queryByRole('region', { name: text.admin.history.title })).toBeNull();
  });
});

describe.each(LANGUAGES)('administración: registro de accesos (%s)', (language, text: Text) => {
  const A = text.admin.audit;
  const region = () => screen.findByRole('region', { name: A.title });

  it('enseña fecha, acción, quién y de quién con los nombres; por defecto solo accesos a datos personales', async () => {
    const { calls } = setup(language, '/admin', {
      'GET /admin/audit-log': () => json(200, paged([auditItem(2, 'sensitive_data_read'), auditItem(1, 'password_reset', { actor: null, subject: null })])),
    });
    const log = await region();
    expect(await within(log).findByText(A.actions.sensitive_data_read)).toBeTruthy();
    expect(within(log).getByText('Administración Ficticia')).toBeTruthy();
    expect(within(log).getByText('Persona Ficticia 2')).toBeTruthy();
    expect(within(log).getByText(A.system)).toBeTruthy();
    expect((within(log).getByRole('checkbox', { name: A.onlyPersonal }) as HTMLInputElement).checked).toBe(true);
    expect(calls('GET', '/admin/audit-log').at(-1)!.query.get('onlyAccessToPersonalData')).toBe('true');
    // Solo lectura: ninguna acción sobre las filas.
    expect(within(within(log).getByRole('list')).queryByRole('button')).toBeNull();
  });

  it('los filtros viajan en la dirección y en la consulta; vacío con filtros ofrece quitarlos', async () => {
    const { user, calls } = setup(language, '/admin');
    const log = await region();
    expect(await within(log).findByText(A.empty)).toBeTruthy();
    await user.click(within(log).getByRole('checkbox', { name: A.onlyPersonal }));
    await waitFor(() => expect(calls('GET', '/admin/audit-log').at(-1)!.query.get('onlyAccessToPersonalData')).toBe('false'));
    await user.selectOptions(within(log).getByLabelText(A.actionLabel), 'role_changed');
    await waitFor(() => expect(calls('GET', '/admin/audit-log').at(-1)!.query.get('action')).toBe('role_changed'));
    expect(await within(log).findByText(A.emptyFiltered)).toBeTruthy();
    const from = within(log).getByLabelText(A.fromLabel);
    await user.type(from, '2026-12-01');
    await waitFor(() => expect(calls('GET', '/admin/audit-log').at(-1)!.query.get('from')).toBe(new Date('2026-12-01T00:00:00').toISOString()));
    await user.click(within(log).getByRole('button', { name: A.clearFilters }));
    await waitFor(() => {
      const query = calls('GET', '/admin/audit-log').at(-1)!.query;
      expect([query.get('action'), query.get('from'), query.get('onlyAccessToPersonalData')]).toEqual([null, null, 'true']);
    });
  });

  it('la persona llega desde su ficha: se nombra, se pide por `userId` y se puede quitar', async () => {
    const { user, calls } = setup(language, `/admin?audit.user=${RESCUER}`);
    const log = await region();
    expect(await within(log).findByText(A.personFilter.replace('{{name}}', 'Persona Ficticia 2'))).toBeTruthy();
    expect(calls('GET', '/admin/audit-log').at(-1)!.query.get('userId')).toBe(RESCUER);
    // Llega desde la ficha: el registro queda a la vista y con el foco, aunque esté al final de la página.
    await waitFor(() => expect(document.activeElement).toBe(within(log).getByRole('heading', { name: A.title })));
    expect(screen.getAllByRole('heading', { level: 2 })[0]!.textContent).toBe(A.title); // va primero
    await user.click(within(log).getByRole('button', { name: A.allPeople }));
    await waitFor(() => expect(calls('GET', '/admin/audit-log').at(-1)!.query.get('userId')).toBeNull());
    expect(screen.getAllByRole('heading', { level: 2 })[0]!.textContent).toBe(A.title); // no se mueve al quitar el filtro
  });

  it('el error se dice con reintento', async () => {
    let fail = true;
    const { user } = setup(language, '/admin', { 'GET /admin/audit-log': () => (fail ? apiError(500, 'INTERNAL') : json(200, paged([auditItem(1, 'certificate_opened')]))) });
    const log = await region();
    const alert = await within(log).findByRole('alert');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: text.state.retry }));
    expect(within(await within(log).findByRole('listitem')).getByText(A.actions.certificate_opened)).toBeTruthy();
  });
});
