// Ofrecerse y retirar la oferta en la vista del rescatista (H6-voluntariado T7, RF-605, INV-20, S-01). Qué botón sale lo dice el servidor
// (`canOffer`, `canWithdraw`, `offerBlockedReason`); aquí se comprueba que la página lo respeta, pide lo correcto y explica cada respuesta.
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { es, fr } from '@onway/i18n';
import { apiError, json, renderApp, rescuer, sessionServer, type Call } from './support';
import { environment, mockGeolocation, restoreGeolocation } from './environment-support';

vi.mock('../src/map', () => ({
  MAP_LAYERS: ['satellite', 'topographic', 'roads'],
  MapView: () => <div data-testid="map" />,
}));

const O = es.myMissions.offer;
const MISSION_ID = '44444444-4444-4444-8444-444444444444';
const OFFER = `/my/missions/${MISSION_ID}/offer`;

const participation = (status: string) => ({ status, offeredAt: '2026-12-01T09:00:00.000Z', decidedAt: status === 'pending' || status === 'withdrawn' ? null : '2026-12-01T10:00:00.000Z' });

const detail = (overrides: Record<string, unknown> = {}) => ({
  id: MISSION_ID,
  name: 'Simulacro ficticio · Valle de Ordesa',
  description: null,
  status: 'active',
  target: { lat: 42.62, lon: -0.05, elevationM: 3100, label: 'Circo de Soaso', country: 'ES', source: 'address' },
  coordinatorName: null,
  coordinatorAlias: 'luimarher',
  points: [],
  myParticipation: null,
  canOffer: true,
  canWithdraw: false,
  offerBlockedReason: null,
  ...overrides,
});

type Handlers = Record<string, (call: Call) => Response | Promise<Response>>;
/** `missions` son los detalles que devuelve el servidor, uno por lectura (el último se repite): así se ve el cambio tras cada acción. */
function setup(missions: Record<string, unknown>[], extra: Handlers = {}, language: 'es' | 'fr' = 'es') {
  let read = 0;
  const server = sessionServer(
    { user: rescuer({ profileStatus: 'complete', nextStep: 'home', locale: language }) },
    {
      [`GET /my/missions/${MISSION_ID}`]: () => json(200, detail(missions[Math.min(read++, missions.length - 1)])),
      [`GET /my/missions/${MISSION_ID}/routes`]: () => json(200, { items: [] }),
      'GET /environment': () => json(200, environment()),
      ...extra,
    },
  );
  const view = renderApp({ route: `/missions/${MISSION_ID}`, fetch: server.api.fetch, language });
  return { ...view, calls: () => server.api.calls.filter((c) => c.path === OFFER) };
}
const region = () => screen.findByRole('region', { name: O.title });

beforeEach(() => mockGeolocation('none'));
afterEach(() => {
  restoreGeolocation();
  vi.restoreAllMocks();
});

describe('ofrecerse (RF-605)', () => {
  it('sin oferta: el botón envía la oferta, se anuncia y pasa a «Retirar mi oferta»', async () => {
    const { user, calls } = setup([{}, { myParticipation: participation('pending'), canOffer: false, canWithdraw: true, offerBlockedReason: 'already_offered' }], {
      [`POST ${OFFER}`]: () => json(201, participation('pending')),
    });
    const section = await region();
    expect(within(section).getByText(O.privacy)).toBeTruthy();
    await user.click(within(section).getByRole('button', { name: O.offer }));
    expect(await within(section).findByText(O.offered)).toBeTruthy();
    expect(await within(section).findByRole('button', { name: O.withdraw })).toBeTruthy();
    expect(within(section).queryByRole('button', { name: O.offer })).toBeNull();
    expect(calls().map((c) => c.method)).toEqual(['POST']);
    expect(screen.getByText(es.myMissions.participation.status.pending)).toBeTruthy();
  });

  it('mientras se envía, el botón lo dice y no se puede pulsar dos veces', async () => {
    let release: (value: Response) => void = () => undefined;
    const { user, calls } = setup([{}], { [`POST ${OFFER}`]: () => new Promise<Response>((resolve) => (release = resolve)) });
    const section = await region();
    await user.click(within(section).getByRole('button', { name: O.offer }));
    const busy = await within(section).findByRole('button', { name: O.offering });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    release(json(201, participation('pending')));
    await waitFor(() => expect(within(section).queryByRole('button', { name: O.offering })).toBeNull());
    expect(calls()).toHaveLength(1);
  });

  it('con el perfil incompleto no hay botón: un aviso enlaza a Mi perfil (INV-20)', async () => {
    setup([{ canOffer: false, offerBlockedReason: 'profile_incomplete' }]);
    const section = await region();
    expect(within(section).getByText(O.profileIncomplete)).toBeTruthy();
    expect(within(section).getByRole('link', { name: O.goToProfile }).getAttribute('href')).toBe('/profile');
    expect(within(section).queryByRole('button')).toBeNull();
  });

  it('si el servidor responde PROFILE_INCOMPLETE, se explica y la página se vuelve a leer', async () => {
    const { user } = setup([{}, { canOffer: false, offerBlockedReason: 'profile_incomplete' }], {
      [`POST ${OFFER}`]: () => apiError(403, 'PROFILE_INCOMPLETE', { missing: ['phone'] }),
    });
    const section = await region();
    await user.click(within(section).getByRole('button', { name: O.offer }));
    expect(await within(section).findByRole('alert')).toHaveProperty('textContent', es.errors.PROFILE_INCOMPLETE);
    expect(await within(section).findByText(O.profileIncomplete)).toBeTruthy();
    expect(within(section).queryByRole('button', { name: O.offer })).toBeNull();
  });

  it('si la misión se cerró mientras tanto, MISSION_NOT_ACTIVE se explica y los botones desaparecen', async () => {
    const { user } = setup([{}, { status: 'closed', canOffer: false, offerBlockedReason: 'mission_not_active' }], {
      [`POST ${OFFER}`]: () => apiError(409, 'MISSION_NOT_ACTIVE'),
    });
    const section = await region();
    await user.click(within(section).getByRole('button', { name: O.offer }));
    await waitFor(() => expect(screen.queryByRole('region', { name: O.title })).toBeNull());
    expect(screen.queryByRole('button', { name: O.offer })).toBeNull();
  });
});

describe('retirar la oferta (RF-605, S-01)', () => {
  it('con la oferta Pendiente: se retira, se anuncia y se puede volver a ofrecer', async () => {
    const { user, calls } = setup(
      [{ myParticipation: participation('pending'), canOffer: false, canWithdraw: true, offerBlockedReason: 'already_offered' }, { myParticipation: participation('withdrawn') }],
      { [`DELETE ${OFFER}`]: () => json(200, participation('withdrawn')) },
    );
    const section = await region();
    expect(within(section).queryByText(O.privacy)).toBeNull();
    await user.click(within(section).getByRole('button', { name: O.withdraw }));
    expect(await within(section).findByText(O.withdrawn)).toBeTruthy();
    expect(await within(section).findByRole('button', { name: O.offer })).toBeTruthy();
    expect(calls().map((c) => c.method)).toEqual(['DELETE']);
    expect(screen.getByText(es.myMissions.participation.status.withdrawn)).toBeTruthy();
  });

  it('un error al retirar se explica y el botón sigue ahí', async () => {
    const { user } = setup([{ myParticipation: participation('pending'), canOffer: false, canWithdraw: true, offerBlockedReason: 'already_offered' }], {
      [`DELETE ${OFFER}`]: () => apiError(500, 'INTERNAL'),
    });
    const section = await region();
    await user.click(within(section).getByRole('button', { name: O.withdraw }));
    expect(await within(section).findByRole('alert')).toBeTruthy();
    expect(within(section).getByRole('button', { name: O.withdraw })).toBeTruthy();
  });
});

describe('sin botones', () => {
  it('una misión cerrada no ofrece ni retira nada', async () => {
    setup([{ status: 'closed', myParticipation: participation('accepted'), canOffer: false, offerBlockedReason: 'mission_not_active' }]);
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.queryByRole('region', { name: O.title })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(`${O.offer}|${O.withdraw}`) })).toBeNull();
  });

  it('aceptado o no seleccionado: la decisión es del coordinador, solo se ve el estado', async () => {
    for (const status of ['accepted', 'not_selected'] as const) {
      const view = setup([{ myParticipation: participation(status), canOffer: false, offerBlockedReason: 'already_offered' }]);
      expect(await screen.findByText(es.myMissions.participation.status[status])).toBeTruthy();
      expect(screen.queryByRole('region', { name: O.title })).toBeNull();
      view.unmount();
    }
  });

  it('en francés', async () => {
    setup([{}], {}, 'fr');
    const section = await screen.findByRole('region', { name: fr.myMissions.offer.title });
    expect(within(section).getByRole('button', { name: fr.myMissions.offer.offer })).toBeTruthy();
  });
});
