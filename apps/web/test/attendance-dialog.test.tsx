// «¿Quién participó?» al cerrar, y equipos y rescatistas en la misión (H6-voluntariado T9, RF-208, RF-802, RF-804, INV-27, doc 02 §4.5).
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { es } from '@onway/i18n';
import { apiError, json, renderApp, sessionServer, sessionUser, type Call } from './support';
import { allActions, MISSION_ID, mission } from './mission-fixtures';

vi.mock('../src/map', () => ({
  MAP_LAYERS: ['satellite', 'topographic', 'roads'],
  MapView: () => <div data-testid="map" />,
}));

const V = es.volunteers;
const L = es.missionDetail.lifecycle;
const PATH = `/missions/${MISSION_ID}`;
const activeActions = { ...allActions, activate: false, close: true };
const TEAM_A = { id: '0000000a-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Equipo Ordesa', locality: 'Torla' };
const TEAM_B = { id: '0000000b-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Grupo Ribagorza', locality: 'Benasque' };
const candidate = (n: number, alias: string, teams = [TEAM_A]) => ({ participationId: `0000000${n}-cccc-4ccc-8ccc-cccccccccccc`, alias, teams });

type Handlers = Record<string, (call: Call) => Response | Promise<Response>>;
function setup(options: { mission?: Record<string, unknown>; candidates?: () => ReturnType<typeof candidate>[]; extra?: Handlers } = {}) {
  const state: { mission: Record<string, unknown> } = { mission: mission({ actions: activeActions, ...options.mission }) };
  const server = sessionServer(
    { user: sessionUser() },
    {
      [`GET ${PATH}`]: () => json(200, state.mission),
      [`GET ${PATH}/routes`]: () => json(200, { items: [] }),
      [`GET ${PATH}/history`]: () => json(200, { items: [], page: 1, pageSize: 20, total: 0 }),
      [`GET ${PATH}/attendance-candidates`]: () => json(200, { items: options.candidates?.() ?? [] }),
      [`POST ${PATH}/close`]: () => {
        state.mission = {
          ...state.mission,
          status: 'closed',
          closedAt: '2026-12-05T12:00:00+00:00',
          actions: { ...allActions, edit: false, activate: false, manageParticipants: false, manageRoutes: false, reopen: true },
        };
        return json(200, state.mission);
      },
      'GET /teams': () =>
        json(200, {
          items: [TEAM_A, TEAM_B].map((team) => ({ ...team, code: team.name.slice(0, 3).toUpperCase(), status: 'active', memberCount: 4 })),
          page: 1,
          pageSize: 200,
          total: 2,
        }),
      'GET /rescuers': () => json(200, { items: [{ userId: '0000000e-eeee-4eee-8eee-eeeeeeeeeeee', displayName: 'Nombre Real', alias: 'aitlasgil', teams: [] }], page: 1, pageSize: 10, total: 1 }),
      ...options.extra,
    },
  );
  const view = renderApp({ route: PATH, fetch: server.api.fetch });
  return { ...view, state, calls: () => server.api.calls };
}
const closeBodies = (calls: Call[]) => calls.filter((c) => c.method === 'POST' && c.path === `${PATH}/close`).map((c) => c.body);
const openClose = async (user: ReturnType<typeof setup>['user']) => {
  await user.click(await screen.findByRole('button', { name: L.close }));
  return screen.findByRole('dialog', { name: V.attendance.title });
};

describe('«¿Quién participó?» (RF-208, INV-27)', () => {
  it('los aceptados salen todos marcados con su alias y equipo; el desmarcado se envía en false y el resumen va en vivo', async () => {
    const { user, calls } = setup({ candidates: () => [candidate(1, 'aitlasgil', []), candidate(2, 'pilezqmur BSC'), candidate(3, 'joacasfer BNS', [TEAM_B])] });
    const dialog = await openClose(user);
    expect(within(dialog).getByText(V.attendance.notice)).toBeTruthy();
    const boxes = await within(dialog).findAllByRole('checkbox');
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, true]);
    expect(within(dialog).getByText(V.list.noTeam)).toBeTruthy();
    expect(within(dialog).getByText('Grupo Ribagorza · Benasque')).toBeTruthy();
    expect(within(dialog).getByText('3 de 3 han participado')).toBeTruthy();

    await user.click(within(dialog).getByRole('checkbox', { name: /pilezqmur BSC/ }));
    expect(within(dialog).getByText('2 de 3 han participado')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: L.closeDialog.confirm }));
    expect(await screen.findByText(L.closed)).toBeTruthy();
    expect(closeBodies(calls())).toEqual([
      {
        attendance: [
          { participationId: candidate(1, '').participationId, participated: true },
          { participationId: candidate(2, '').participationId, participated: false },
          { participationId: candidate(3, '').participationId, participated: true },
        ],
      },
    ]);
  });

  it('«Desmarcar todos» y «Marcar todos»', async () => {
    const { user, calls } = setup({ candidates: () => [candidate(1, 'aitlasgil'), candidate(2, 'pilezqmur BSC')] });
    const dialog = await openClose(user);
    await within(dialog).findAllByRole('checkbox');
    await user.click(within(dialog).getByRole('button', { name: V.attendance.unmarkAll }));
    expect(within(dialog).getByText('0 de 2 han participado')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: V.attendance.markAll }));
    expect(within(dialog).getByText('2 de 2 han participado')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: V.attendance.unmarkAll }));
    await user.click(within(dialog).getByRole('button', { name: L.closeDialog.confirm }));
    await screen.findByText(L.closed);
    expect((closeBodies(calls())[0] as { attendance: { participated: boolean }[] }).attendance.every((a) => !a.participated)).toBe(true);
  });

  it('sin aceptados, solo pide confirmar y envía la asistencia vacía', async () => {
    const { user, calls } = setup();
    await user.click(await screen.findByRole('button', { name: L.close }));
    const dialog = await screen.findByRole('dialog', { name: L.closeDialog.title });
    expect(await within(dialog).findByText(L.closeDialog.noParticipants)).toBeTruthy();
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: L.closeDialog.confirm }));
    await screen.findByText(L.closed);
    expect(closeBodies(calls())).toEqual([{ attendance: [] }]);
  });

  it('ATTENDANCE_INCOMPLETE: relee la lista, quien llegó entra marcado, se avisa y el segundo intento lo incluye', async () => {
    let list = [candidate(1, 'aitlasgil')];
    let first = true;
    const { user, calls } = setup({
      candidates: () => list,
      extra: {
        [`POST ${PATH}/close`]: () => {
          if (first) {
            first = false;
            list = [candidate(1, 'aitlasgil'), candidate(2, 'nuevo BNS')];
            return apiError(422, 'ATTENDANCE_INCOMPLETE', { missingParticipationIds: [candidate(2, '').participationId] });
          }
          return json(200, mission({ status: 'closed', actions: { ...allActions, reopen: true } }));
        },
      },
    });
    const dialog = await openClose(user);
    await user.click(within(dialog).getByRole('checkbox', { name: /aitlasgil/ }));
    await user.click(within(dialog).getByRole('button', { name: L.closeDialog.confirm }));
    expect(await within(dialog).findByText(V.attendance.incomplete)).toBeTruthy();
    const arrived = await within(dialog).findByRole('checkbox', { name: /nuevo BNS/ });
    expect((arrived as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByRole('checkbox', { name: /aitlasgil/ }) as HTMLInputElement).checked).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: L.closeDialog.confirm }));
    await waitFor(() => expect(closeBodies(calls())).toHaveLength(2));
    expect(closeBodies(calls())[1]).toEqual({
      attendance: [
        { participationId: candidate(1, '').participationId, participated: false },
        { participationId: candidate(2, '').participationId, participated: true },
      ],
    });
  });
});

describe('equipos y rescatistas en la misión (RF-802, RF-804)', () => {
  const section = () => screen.findByRole('region', { name: V.section.title });

  it('enseña los recuentos, el enlace a la bandeja y los equipos asignados', async () => {
    setup({ mission: { participants: { accepted: 3, pending: 2 }, teams: [TEAM_A] } });
    const region = await section();
    expect(within(region).getByText('3')).toBeTruthy();
    expect(within(region).getByText('2')).toBeTruthy();
    expect(within(region).getByRole('link', { name: V.section.open }).getAttribute('href')).toBe(`${PATH}/volunteers`);
    expect(within(region).getByText('Equipo Ordesa · Torla')).toBeTruthy();
  });

  it('añadir un equipo: el ya asignado no se puede elegir; envía los elegidos y dice cuántos entraron y cuántos ya estaban', async () => {
    const { user, calls } = setup({ mission: { teams: [TEAM_A] }, extra: { [`POST ${PATH}/teams`]: () => json(200, { added: 3, alreadyPresent: 1 }) } });
    const region = await section();
    await user.click(within(region).getByRole('button', { name: V.section.addTeams }));
    const dialog = await screen.findByRole('dialog', { name: V.addTeams.title });
    const assigned = await within(dialog).findByRole('checkbox', { name: /^Equipo Ordesa · Torla/ });
    expect((assigned as HTMLInputElement).disabled).toBe(true);
    await user.click(within(dialog).getByRole('checkbox', { name: /^Grupo Ribagorza · Benasque/ }));
    await user.click(within(dialog).getByRole('button', { name: V.addTeams.confirm }));
    expect(await within(region).findByText(V.section.added.replace('{{added}}', '3').replace('{{alreadyPresent}}', '1'))).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls().filter((c) => c.method === 'POST' && c.path === `${PATH}/teams`)[0]!.body).toEqual({ teamIds: [TEAM_B.id] });
  });

  it('añadir un rescatista: el selector enseña el alias, no el nombre; envía su id y dice el resultado', async () => {
    const { user, calls } = setup({ extra: { [`POST ${PATH}/participations`]: () => json(200, { added: 1, alreadyPresent: 0 }) } });
    const region = await section();
    await user.click(within(region).getByRole('button', { name: V.section.addParticipants }));
    const dialog = await screen.findByRole('dialog', { name: V.addParticipants.title });
    await user.click(await within(dialog).findByRole('checkbox', { name: /aitlasgil/ }));
    expect(within(dialog).queryByText('Nombre Real')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: V.addParticipants.confirm }));
    expect(await within(region).findByText(V.section.added.replace('{{added}}', '1').replace('{{alreadyPresent}}', '0'))).toBeTruthy();
    expect(calls().filter((c) => c.method === 'POST' && c.path === `${PATH}/participations`)[0]!.body).toEqual({ userIds: ['0000000e-eeee-4eee-8eee-eeeeeeeeeeee'] });
  });

  it('quitar un equipo pide confirmación, llama al servidor y lo anuncia', async () => {
    const { user, calls } = setup({ mission: { teams: [TEAM_A] }, extra: { [`DELETE ${PATH}/teams/${TEAM_A.id}`]: () => json(204, null) } });
    const region = await section();
    await user.click(within(region).getByRole('button', { name: V.section.removeTeamFor.replace('{{name}}', 'Equipo Ordesa') }));
    const dialog = await screen.findByRole('dialog', { name: V.removeTeam.title });
    expect(within(dialog).getByText(V.removeTeam.body.replace('{{name}}', 'Equipo Ordesa'))).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: V.removeTeam.confirm }));
    expect(await within(region).findByText(V.section.teamRemoved.replace('{{name}}', 'Equipo Ordesa'))).toBeTruthy();
    expect(calls().filter((c) => c.method === 'DELETE' && c.path === `${PATH}/teams/${TEAM_A.id}`)).toHaveLength(1);
  });

  it('sin poder gestionar (misión cerrada o administrador), sin botones de añadir ni quitar', async () => {
    setup({ mission: { status: 'closed', teams: [TEAM_A], actions: { ...allActions, manageParticipants: false } } });
    const region = await section();
    expect(within(region).queryByRole('button', { name: V.section.addTeams })).toBeNull();
    expect(within(region).queryByRole('button', { name: V.section.removeTeamFor.replace('{{name}}', 'Equipo Ordesa') })).toBeNull();
    expect(within(region).getByRole('link', { name: V.section.open })).toBeTruthy();
  });
});
