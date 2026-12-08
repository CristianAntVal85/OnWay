// «Historial de misiones» y «Mis datos y privacidad» en Mi perfil (H6-privacidad T7): RF-809, RF-812, INV-22, D-P2, D-P3.
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { es, fr } from '@onway/i18n';
import { apiError, json, renderApp, rescuer, sessionServer, type Call } from './support';

const P = es.profile;
const page = <T,>(items: T[], total = items.length) => ({ items, page: 1, pageSize: 10, total });

const profile = () => ({
  status: 'complete',
  fullName: 'Rescatista Demo',
  email: 'rescatista1@example.org',
  phone: '+34 600 000 001',
  document: { type: 'dni', masked: '•••••••8Z' },
  addressSummary: '•••••, 22600 Sabiñánigo (ES)',
  skills: [],
  teams: [],
  missingFields: [],
  completedAt: '2026-11-22T09:00:00.000Z',
});

const historyItem = {
  missionId: '44444444-4444-4444-8444-444444444444',
  missionName: 'Simulacro ficticio · Maladeta',
  targetLabel: null,
  activatedAt: '2026-10-01T08:00:00.000Z',
  closedAt: '2026-10-02T18:00:00.000Z',
  team: { id: '33333333-3333-4333-8333-333333333333', name: 'Equipo Benasque', locality: 'Benasque' },
};
const accessItems = [
  { occurredAt: '2026-12-01T10:00:00.000Z', action: 'sensitive_data_read', actor: { id: '55555555-5555-4555-8555-555555555555', alias: 'admdemo', anonymized: false }, actorRole: 'admin' },
  { occurredAt: '2026-11-30T10:00:00.000Z', action: 'certificate_opened', actor: { id: '66666666-6666-4666-8666-666666666666', alias: 'coordemo', anonymized: false }, actorRole: 'coordinator' },
];

type Handlers = Record<string, (call: Call) => Response | Promise<Response>>;

function setup(options: { language?: 'es' | 'fr'; extra?: Handlers; history?: unknown[]; access?: unknown[] } = {}) {
  const server = sessionServer(
    { user: rescuer({ profileStatus: 'complete', nextStep: 'home', locale: options.language ?? 'es' }) },
    {
      'GET /my/profile': () => json(200, profile()),
      'GET /my/skills': () => json(200, { items: [] }),
      'GET /my/history': () => json(200, page(options.history ?? [historyItem])),
      'GET /my/access-log': () => json(200, page(options.access ?? accessItems)),
      ...options.extra,
    },
  );
  const view = renderApp({ route: '/profile', fetch: server.api.fetch, language: options.language ?? 'es' });
  return { ...server, ...view, calls: () => server.api.calls };
}

const section = async (title: string) => (await screen.findByRole('heading', { name: title })).closest('section') as HTMLElement;

describe('historial de misiones (RF-809)', () => {
  it('enseña cada misión con sus fechas y el equipo, en solo lectura', async () => {
    setup();
    const history = await section(P.history.title);
    expect(await within(history).findByText(historyItem.missionName)).toBeTruthy();
    expect(within(history).getByText(/Con Equipo Benasque · Benasque/)).toBeTruthy();
    expect(within(history).queryByRole('button')).toBeNull();
  });

  it('sin misiones confirmadas lo dice', async () => {
    setup({ history: [] });
    const history = await section(P.history.title);
    expect(await within(history).findByText(P.history.empty)).toBeTruthy();
  });
});

describe('mis datos y privacidad (RF-812, D-P2, D-P3)', () => {
  it('quién ha accedido: por alias y rol, nunca por el nombre', async () => {
    setup();
    const privacy = await section(P.privacy.title);
    expect(await within(privacy).findByText(P.privacy.actions.sensitive_data_read)).toBeTruthy();
    expect(within(privacy).getByText(/admdemo \(administrador\)/)).toBeTruthy();
    expect(within(privacy).getByText(/coordemo \(coordinador\)/)).toBeTruthy();
  });

  it('una persona anonimizada sale como «Participante anónimo»', async () => {
    setup({ access: [{ ...accessItems[0], actor: { id: '55555555-5555-4555-8555-555555555555', alias: null, anonymized: true } }] });
    const privacy = await section(P.privacy.title);
    expect(await within(privacy).findByText(new RegExp(`${es.common.anonymous} \\(administrador\\)`))).toBeTruthy();
  });

  it('sin accesos lo dice', async () => {
    setup({ access: [] });
    const privacy = await section(P.privacy.title);
    expect(await within(privacy).findByText(P.privacy.accessEmpty)).toBeTruthy();
  });

  it('«Eliminar mis datos»: el foco empieza en Cancelar y no envía nada sin la contraseña ni ELIMINAR', async () => {
    const { user, calls } = setup();
    await user.click(await screen.findByRole('button', { name: P.privacy.delete }));
    const dialog = await screen.findByRole('dialog', { name: P.privacy.deleteTitle });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: P.privacy.cancel }));
    expect(within(dialog).getByText(P.privacy.deleteKeeps)).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: P.privacy.deleteSubmit }));
    expect(await within(dialog).findByText(P.privacy.passwordRequired)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByLabelText(P.privacy.password));

    await user.type(within(dialog).getByLabelText(P.privacy.password), 'una-clave');
    await user.type(within(dialog).getByLabelText(P.privacy.confirmLabel), 'eliminar');
    await user.click(within(dialog).getByRole('button', { name: P.privacy.deleteSubmit }));
    expect(await within(dialog).findByText(P.privacy.confirmMismatch)).toBeTruthy();
    expect(calls().some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: P.privacy.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('una contraseña errónea se dice en su campo y no cierra el diálogo', async () => {
    const { user } = setup({ extra: { 'DELETE /my/profile': () => apiError(401, 'INVALID_CREDENTIALS') } });
    await user.click(await screen.findByRole('button', { name: P.privacy.delete }));
    const dialog = await screen.findByRole('dialog', { name: P.privacy.deleteTitle });
    await user.type(within(dialog).getByLabelText(P.privacy.password), 'otra-clave');
    await user.type(within(dialog).getByLabelText(P.privacy.confirmLabel), 'ELIMINAR');
    await user.click(within(dialog).getByRole('button', { name: P.privacy.deleteSubmit }));
    expect(await within(dialog).findByText(es.errors.INVALID_CREDENTIALS)).toBeTruthy();
    expect(within(dialog).getByLabelText(P.privacy.password).getAttribute('aria-invalid')).toBe('true');
  });

  it('con la contraseña y ELIMINAR, envía el cuerpo exacto y lleva al acceso con el aviso', async () => {
    const { user, calls } = setup({ extra: { 'DELETE /my/profile': () => json(204, null) } });
    await user.click(await screen.findByRole('button', { name: P.privacy.delete }));
    const dialog = await screen.findByRole('dialog', { name: P.privacy.deleteTitle });
    await user.type(within(dialog).getByLabelText(P.privacy.password), 'una-clave');
    await user.type(within(dialog).getByLabelText(P.privacy.confirmLabel), 'ELIMINAR');
    await user.click(within(dialog).getByRole('button', { name: P.privacy.deleteSubmit }));
    expect(await screen.findByText(es.session.dataDeleted)).toBeTruthy();
    expect(calls().find((c) => c.method === 'DELETE')?.body).toEqual({ password: 'una-clave', confirm: 'ELIMINAR' });
  });

  it('en francés', async () => {
    setup({ language: 'fr' });
    expect(await screen.findByRole('heading', { name: fr.profile.privacy.title })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: fr.profile.history.title })).toBeTruthy();
    expect(await screen.findByText(/admdemo \(administrateur\)/)).toBeTruthy();
  });
});
