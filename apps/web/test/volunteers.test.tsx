// Bandeja de voluntarios del personal (H6-voluntariado T8, RF-803, RN-21, D-35, D-V3, D-V4, D-V9, INV-28 en lo que se ve, doc 02 §3.7).
// Un servidor simulado con estado: la lista filtra por estado y alias y las acciones en bloque cambian las filas, como el API real.
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { es, fr } from '@onway/i18n';
import { admin, apiError, json, renderApp, sessionServer, sessionUser, type Call } from './support';
import { MISSION_ID, mission, noActions } from './mission-fixtures';

const V = es.volunteers;
const PATH = `/missions/${MISSION_ID}/volunteers`;
const BASE = `/missions/${MISSION_ID}/participations`;
const TEAM = { id: '0000000a-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Equipo Ordesa', locality: 'Torla' };

type Status = 'pending' | 'accepted' | 'not_selected' | 'removed' | 'withdrawn';
interface Row {
  id: string;
  alias: string;
  anonymized?: boolean;
  status: Status;
  teams: (typeof TEAM)[];
}
const rowId = (n: number) => `${String(n).padStart(8, '0')}-pppp-4ppp-8ppp-pppppppppppp`.replace(/p/g, 'b');
const people = (count: number, status: Status = 'pending', start = 1): Row[] =>
  Array.from({ length: count }, (_, i) => ({ id: rowId(start + i), alias: `alias${String(start + i).padStart(2, '0')}`, status, teams: i % 2 === 0 ? [TEAM] : [] }));

const FROM: Record<string, Status[]> = { accept: ['pending', 'removed'], reject: ['pending'], reconsider: ['not_selected'], remove: ['accepted'] };
const TO: Record<string, Status> = { accept: 'accepted', reject: 'not_selected', reconsider: 'pending', remove: 'removed' };

function server(rows: Row[], options: { mission?: Record<string, unknown>; user?: ReturnType<typeof sessionUser>; card?: (row: Row) => Response; bulk?: (call: Call) => Response | undefined } = {}) {
  const list = (query: URLSearchParams) => {
    const status = query.get('status') ?? 'pending';
    const q = query.get('q')?.toLowerCase() ?? '';
    return rows.filter((r) => r.status === status && (!q || r.alias.includes(q)) && (!query.get('teamId') || r.teams.some((t) => t.id === query.get('teamId'))));
  };
  const item = (r: Row) => ({
    id: r.id,
    userId: r.id.replace('bbbb', 'cccc'),
    alias: r.alias,
    anonymized: r.anonymized ?? false,
    teams: r.teams,
    status: r.status,
    origin: 'volunteer',
    offeredAt: '2026-12-01T09:00:00.000Z',
    decidedAt: null,
  });
  const bulkBodies: Record<string, unknown>[] = [];
  const s = sessionServer(
    { user: options.user ?? sessionUser() },
    {
      [`GET /missions/${MISSION_ID}`]: () => json(200, mission(options.mission)),
      'GET /teams': () => json(200, { items: [{ id: TEAM.id, name: TEAM.name, code: 'TRL', locality: TEAM.locality, status: 'active', memberCount: 3 }], page: 1, pageSize: 200, total: 1 }),
      [`GET ${BASE}`]: ({ query }) => {
        const all = list(query);
        const page = Number(query.get('page') ?? 1);
        const size = Number(query.get('pageSize') ?? 25);
        const count = (st: Status) => rows.filter((r) => r.status === st).length;
        return json(200, {
          items: all.slice((page - 1) * size, page * size).map(item),
          page,
          pageSize: size,
          total: all.length,
          counts: { pending: count('pending'), accepted: count('accepted'), notSelected: count('not_selected') },
        });
      },
      [`POST ${BASE}/bulk`]: (call) => {
        const body = call.body as { action: string; selection: { mode: string; ids?: string[]; filter?: Record<string, string>; exceptIds?: string[] }; expectedCount?: number };
        bulkBodies.push(body);
        const custom = options.bulk?.(call);
        if (custom) return custom;
        const targets =
          body.selection.mode === 'ids'
            ? body.selection.ids!.map((id) => rows.find((r) => r.id === id))
            : list(new URLSearchParams(body.selection.filter)).filter((r) => !body.selection.exceptIds!.includes(r.id));
        const movable = targets.filter((r): r is Row => r !== undefined && FROM[body.action]!.includes(r.status));
        if (body.action === 'remove' && movable.length !== body.expectedCount) return apiError(409, 'STALE_RESOURCE');
        const skipped = targets.filter((r) => !r || !movable.includes(r)).map((r, i) => ({ id: r?.id ?? body.selection.ids![i]!, reason: r ? 'state_changed' : 'not_found' }));
        for (const r of movable) r.status = TO[body.action]!;
        return json(200, { affected: movable.length, skipped });
      },
    },
  );
  // El simulador no entiende parámetros en la ruta: la ficha se resuelve aquí.
  const fetchWithCard: typeof fetch = async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const match = url.pathname.match(new RegExp(`${BASE}/([0-9a-f-]{36})$`));
    if (match && (init?.method ?? 'GET') === 'GET') {
      const r = rows.find((row) => row.id === match[1]);
      if (!r || r.status === 'withdrawn' || r.status === 'removed') return apiError(404, 'NOT_FOUND');
      return options.card ? options.card(r) : json(200, card(r));
    }
    return s.api.fetch(input, init);
  };
  const card = (r: Row) => ({
    participation: item(r),
    fullName: `Nombre Real ${r.alias}`,
    skills: [{ id: '0000000d-dddd-4ddd-8ddd-dddddddddddd', name: 'Primeros auxilios', kind: 'course', issuer: null, issuedOn: null, expiresOn: null, hasCertificate: true }],
    contact: r.status === 'pending' || r.status === 'accepted' ? { phone: '+34 600 000 101', email: `${r.alias}@example.org` } : null,
  });
  return { fetch: fetchWithCard, bulkBodies, rows };
}

function setup(rows: Row[], options: Parameters<typeof server>[1] & { route?: string; language?: 'es' | 'fr' } = {}) {
  const s = server(rows, options);
  const view = renderApp({ route: options.route ?? PATH, fetch: s.fetch, language: options.language ?? 'es' });
  return { ...view, ...s };
}
const listOf = () => screen.findByRole('list', { name: V.list.label });

describe('la bandeja (RF-803, RN-21, D-35)', () => {
  it('abre en Pendientes con los contadores; cada fila lleva solo alias, equipos con localidad, estado y fecha', async () => {
    setup([...people(2), ...people(1, 'accepted', 10)]);
    const list = await listOf();
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole('button', { name: V.list.open.replace('{{alias}}', 'alias01') })).toBeTruthy();
    expect(within(rows[0]!).getByText('Equipo Ordesa · Torla')).toBeTruthy();
    expect(within(rows[1]!).getByText(V.list.noTeam)).toBeTruthy();
    expect(screen.getByRole('tab', { name: V.tabs.pending.replace('{{count}}', '2') }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: V.tabs.accepted.replace('{{count}}', '1') })).toBeTruthy();
    // Nada personal en la lista: ni nombre real ni contacto.
    expect(list.textContent).not.toMatch(/Nombre Real|@example\.org|\+34/);
  });

  it('la fecha de quien se ofreció no repite cómo entró; un alias vacío sale como «Sin alias»', async () => {
    setup([{ id: rowId(1), alias: '', status: 'pending', teams: [] }]);
    const row = within(await listOf()).getAllByRole('listitem')[0]!;
    expect(row.textContent).toContain(V.list.offeredAt.replace('{{date}}', ''));
    expect(row.textContent).not.toContain(`${V.list.origin.volunteer} ·`);
    expect(within(row).getByRole('button', { name: V.list.open.replace('{{alias}}', es.common.noAlias) }).textContent).toBe(es.common.noAlias);
  });

  it('quien eliminó sus datos sale como «Participante anónimo» (INV-22, D-P1)', async () => {
    setup([{ id: rowId(1), alias: '', anonymized: true, status: 'pending', teams: [] }]);
    const row = within(await listOf()).getAllByRole('listitem')[0]!;
    expect(within(row).getByRole('button', { name: V.list.open.replace('{{alias}}', es.common.anonymous) }).textContent).toBe(es.common.anonymous);
  });

  it('vacía: «Nadie se ha ofrecido todavía»; en planificación, el aviso de activar', async () => {
    const view = setup([]);
    expect(await screen.findByText(V.empty.pending)).toBeTruthy();
    view.unmount();
    setup([], { mission: { status: 'planning' } });
    expect(await screen.findByText(V.empty.planning)).toBeTruthy();
  });

  it('sin resultados con la búsqueda: «Ningún rescatista coincide» y «Limpiar filtros» los quita', async () => {
    const { user } = setup(people(2));
    await listOf();
    await user.type(screen.getByRole('searchbox', { name: V.filters.searchLabel }), 'zzz');
    await user.click(screen.getByRole('button', { name: V.filters.searchSubmit }));
    expect(await screen.findByText(V.empty.filtered)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: V.filters.clear }));
    expect(within(await listOf()).getAllByRole('listitem')).toHaveLength(2);
  });

  it('error: lo dice y permite reintentar', async () => {
    let fail = true;
    const rows = people(1);
    const s = server(rows);
    const fetchFailing: typeof fetch = async (input, init) => {
      if (fail && new URL(String(input), 'http://localhost').pathname.endsWith('/participations')) return apiError(500, 'INTERNAL');
      return s.fetch(input, init);
    };
    const { user } = renderApp({ route: PATH, fetch: fetchFailing });
    expect(await screen.findByRole('alert')).toBeTruthy();
    fail = false;
    await user.click(screen.getByRole('button', { name: es.state.retry }));
    expect(within(await listOf()).getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('selección y acciones en bloque', () => {
  it('aceptar lo marcado envía los ids y anuncia el resultado', async () => {
    const { user, bulkBodies } = setup(people(3));
    await listOf();
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias01') }));
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias03') }));
    expect(screen.getByText(V.selection.count.replace('{{count}}', '2'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: V.actions.accept }));
    expect(await screen.findByText(V.result.accept.replace('{{count}}', '2'))).toBeTruthy();
    expect(bulkBodies).toEqual([{ action: 'accept', selection: { mode: 'ids', ids: [rowId(1), rowId(3)] } }]);
    expect(within(await listOf()).getAllByRole('listitem')).toHaveLength(1);
  });

  it('«Seleccionar los N resultados» envía el filtro con las excepciones; «Ninguno» limpia', async () => {
    const { user, bulkBodies } = setup(people(30));
    await listOf();
    await user.click(screen.getByRole('checkbox', { name: V.selection.page }));
    expect(screen.getByText(V.selection.pageSelected.replace('{{count}}', '25'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: V.selection.selectAll.replace('{{total}}', '30') }));
    expect(screen.getByText(V.selection.allSelected.replace('{{count}}', '30'))).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias02') }));
    expect(screen.getByText(V.selection.count.replace('{{count}}', '29'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: V.actions.reject }));
    expect(await screen.findByText(V.result.reject.replace('{{count}}', '29'))).toBeTruthy();
    expect(bulkBodies[0]).toEqual({ action: 'reject', selection: { mode: 'filter', filter: { status: 'pending' }, exceptIds: [rowId(2)] } });

    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias02') }));
    await user.click(screen.getByRole('button', { name: V.selection.none }));
    expect(screen.queryByText(V.selection.count.replace('{{count}}', '1'))).toBeNull();
  });

  it('las omitidas se cuentan en el resultado', async () => {
    const rows = people(2);
    const { user } = setup(rows, {
      bulk: () => {
        rows[0]!.status = 'accepted';
        return json(200, { affected: 1, skipped: [{ id: rows[1]!.id, reason: 'state_changed' }] });
      },
    });
    await listOf();
    await user.click(screen.getByRole('checkbox', { name: V.selection.page }));
    await user.click(screen.getByRole('button', { name: V.actions.accept }));
    expect(await screen.findByText(`${V.result.accept.replace('{{count}}', '1')} ${V.result.skipped.replace('{{count}}', '1')}`)).toBeTruthy();
  });

  it('Reconsiderar en No seleccionados los devuelve a Pendientes', async () => {
    const { user, bulkBodies } = setup(people(1, 'not_selected'), { route: `${PATH}?tab=not_selected` });
    await listOf();
    expect(screen.queryByRole('button', { name: V.actions.accept })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias01') }));
    await user.click(screen.getByRole('button', { name: V.actions.reconsider }));
    expect(await screen.findByText(V.result.reconsider.replace('{{count}}', '1'))).toBeTruthy();
    expect(bulkBodies[0]).toMatchObject({ action: 'reconsider' });
  });
});

describe('quitar y deshacer (D-V3, D-V4)', () => {
  it('pide confirmar con el número de afectados, envía expectedCount y «Deshacer» los vuelve a aceptar', async () => {
    const { user, bulkBodies, rows } = setup(people(3, 'accepted'), { route: `${PATH}?tab=accepted` });
    await listOf();
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias01') }));
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias02') }));
    await user.click(screen.getByRole('button', { name: V.actions.remove }));
    const dialog = await screen.findByRole('dialog', { name: V.remove.title });
    expect(within(dialog).getByText(V.remove.description.replace('{{count}}', '2'))).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: V.remove.confirm.replace('{{count}}', '2') }));
    expect(await screen.findByText(V.result.remove.replace('{{count}}', '2'))).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bulkBodies[0]).toEqual({ action: 'remove', selection: { mode: 'ids', ids: [rowId(1), rowId(2)] }, expectedCount: 2 });
    expect(rows.filter((r) => r.status === 'removed')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: V.result.undo }));
    expect(await screen.findByText(V.result.undone.replace('{{count}}', '2'))).toBeTruthy();
    expect(bulkBodies[1]).toEqual({ action: 'accept', selection: { mode: 'ids', ids: [rowId(1), rowId(2)] } });
    expect(rows.every((r) => r.status === 'accepted')).toBe(true);
  });

  it('quitar los N resultados: el filtro con expectedCount, y el deshacer con los ids de esos resultados', async () => {
    const { user, bulkBodies } = setup(people(27, 'accepted'), { route: `${PATH}?tab=accepted` });
    await listOf();
    await user.click(screen.getByRole('checkbox', { name: V.selection.page }));
    await user.click(screen.getByRole('button', { name: V.selection.selectAll.replace('{{total}}', '27') }));
    await user.click(screen.getByRole('checkbox', { name: V.list.select.replace('{{alias}}', 'alias01') }));
    await user.click(screen.getByRole('button', { name: V.actions.remove }));
    const dialog = await screen.findByRole('dialog', { name: V.remove.title });
    await user.click(within(dialog).getByRole('button', { name: V.remove.confirm.replace('{{count}}', '26') }));
    expect(await screen.findByText(V.result.remove.replace('{{count}}', '26'))).toBeTruthy();
    expect(bulkBodies[0]).toEqual({ action: 'remove', selection: { mode: 'filter', filter: { status: 'accepted' }, exceptIds: [rowId(1)] }, expectedCount: 26 });
    await user.click(screen.getByRole('button', { name: V.result.undo }));
    await screen.findByText(V.result.undone.replace('{{count}}', '26'));
    const undo = bulkBodies[1] as { selection: { ids: string[] } };
    expect(undo.selection.ids).toHaveLength(26);
    expect(undo.selection.ids).not.toContain(rowId(1));
  });

  it('si la cifra cambió mientras tanto (409), lo explica en el diálogo y no quita a nadie', async () => {
    const rows = people(2, 'accepted');
    const { user } = setup(rows, { route: `${PATH}?tab=accepted`, bulk: () => apiError(409, 'STALE_RESOURCE') });
    await listOf();
    await user.click(screen.getByRole('checkbox', { name: V.selection.page }));
    await user.click(screen.getByRole('button', { name: V.actions.remove }));
    const dialog = await screen.findByRole('dialog', { name: V.remove.title });
    await user.click(within(dialog).getByRole('button', { name: V.remove.confirm.replace('{{count}}', '2') }));
    expect(await within(dialog).findByText(V.result.stale)).toBeTruthy();
    expect(rows.every((r) => r.status === 'accepted')).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: V.remove.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: V.actions.remove }));
  });
});

describe('la ficha (D-35, INV-28)', () => {
  it('lleva el nombre real, el alias, equipos, habilidades con su certificado, el contacto y el pie; se decide desde ella', async () => {
    const { user, bulkBodies } = setup(people(1));
    await listOf();
    await user.click(screen.getByRole('button', { name: V.list.open.replace('{{alias}}', 'alias01') }));
    const card = await screen.findByRole('complementary', { name: V.card.title });
    expect(await within(card).findByRole('heading', { level: 2, name: 'Nombre Real alias01' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(within(card).getByRole('heading', { level: 2 })));
    expect(within(card).getByText('Equipo Ordesa · Torla')).toBeTruthy();
    expect(within(card).getByRole('link', { name: '+34 600 000 101' }).getAttribute('href')).toBe('tel:+34600000101');
    expect(within(card).getByRole('link', { name: 'alias01@example.org' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: es.profile.skills.openFor.replace('{{name}}', 'Primeros auxilios') })).toBeTruthy();
    expect(within(card).getByText(V.card.footer)).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: V.card.accept }));
    expect(await screen.findByText(V.card.accepted.replace('{{alias}}', 'alias01'))).toBeTruthy();
    expect(bulkBodies[0]).toEqual({ action: 'accept', selection: { mode: 'ids', ids: [rowId(1)] } });
  });

  it('de un No seleccionado, sin contacto (INV-28) y sin botones de decidir', async () => {
    const { user } = setup(people(1, 'not_selected'), { route: `${PATH}?tab=not_selected` });
    await listOf();
    await user.click(screen.getByRole('button', { name: V.list.open.replace('{{alias}}', 'alias01') }));
    const card = await screen.findByRole('complementary', { name: V.card.title });
    expect(await within(card).findByText(V.card.noContact)).toBeTruthy();
    expect(within(card).queryByRole('link', { name: /@example\.org/ })).toBeNull();
    expect(within(card).queryByRole('button', { name: V.card.accept })).toBeNull();
  });

  it('una oferta que se retiró mientras tanto: la ficha lo dice; cerrarla devuelve el foco a la fila', async () => {
    const rows = people(1);
    const { user } = setup(rows);
    await listOf();
    rows[0]!.status = 'withdrawn';
    await user.click(screen.getByRole('button', { name: V.list.open.replace('{{alias}}', 'alias01') }));
    const card = await screen.findByRole('complementary', { name: V.card.title });
    expect(await within(card).findByText(V.card.gone)).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: V.card.close }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: V.card.title })).toBeNull());
    await waitFor(() => expect(document.activeElement?.id).toBe(`open-${rowId(1)}`));
  });
});

describe('solo lectura', () => {
  it('el administrador consulta sin casillas ni acciones, con el aviso', async () => {
    setup(people(2), { user: admin(), mission: { actions: noActions } });
    await listOf();
    expect(screen.getByText(V.readOnlyRole)).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: V.actions.accept })).toBeNull();
  });

  it('con la misión cerrada, lo mismo con su aviso', async () => {
    setup(people(1, 'accepted'), { route: `${PATH}?tab=accepted`, mission: { status: 'closed', actions: noActions } });
    await listOf();
    expect(screen.getByText(V.readOnlyClosed)).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('en francés', async () => {
    setup(people(1), { language: 'fr', user: sessionUser({ locale: 'fr' }) });
    expect(await screen.findByRole('list', { name: fr.volunteers.list.label })).toBeTruthy();
    expect(screen.getByRole('tab', { name: fr.volunteers.tabs.pending.replace('{{count}}', '1') })).toBeTruthy();
  });
});
