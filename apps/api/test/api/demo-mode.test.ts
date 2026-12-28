// Demonstration mode (D-36, odd/tasks/h7-despliegue.md S1): shared accounts that nobody may spoil. Fictitious data (rule 10).
import { randomUUID } from 'node:crypto';
import { DEMO_RESTRICTED_OPERATIONS, ENDPOINTS, ERROR_HTTP, ErrorResponse, FileRef } from '@onway/contracts';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { login, mustLogin, startApp, withSession, type Session, type TestApp } from '../support/app.js';
import { Fixtures, TEST_PASSWORD, type Member } from '../support/fixtures.js';

let demo: TestApp;
let plain: TestApp;
let fixtures: Fixtures;
let orgId: string;
const members = {} as Record<'admin' | 'coordinator' | 'rescuer', Member>;

type Actor = keyof typeof members | 'public';
const NEW_PASSWORD = 'another-long-password-1';

/** Who may call each restricted operation, with a body the contract accepts: without the mode it would go through (or fail for its own reasons). */
const CASES: Record<(typeof DEMO_RESTRICTED_OPERATIONS)[number], { as: Actor; body?: () => unknown; path?: () => string }> = {
  register: {
    as: 'public',
    body: () => ({ email: `demo-${randomUUID()}@example.org`, password: NEW_PASSWORD, passwordConfirm: NEW_PASSWORD, displayName: 'Nadie', inviteCode: 'INV-0000000000000000', locale: 'es' }),
  },
  forgotPassword: { as: 'public', body: () => ({ email: members.rescuer.email }) },
  resetPassword: { as: 'public', body: () => ({ token: 'x'.repeat(43), newPassword: NEW_PASSWORD }) },
  changePassword: { as: 'rescuer', body: () => ({ currentPassword: 'a-wrong-password-1', newPassword: NEW_PASSWORD }) },
  updateMe: { as: 'rescuer', body: () => ({ displayName: 'Otro Nombre', locale: 'fr' }) },
  updateMyProfile: { as: 'rescuer', body: () => ({ fullName: 'Nombre Inventado' }) },
  deleteMyData: { as: 'rescuer', body: () => ({ password: 'a-wrong-password-1', confirm: 'ELIMINAR' }) },
  getInviteCode: { as: 'admin' },
  rotateInviteCode: { as: 'admin', body: () => ({}) },
  decideSignupRequests: { as: 'admin', body: () => ({ selection: { mode: 'ids', ids: [randomUUID()] }, action: 'reject' }) },
  updateUser: { as: 'admin', body: () => ({ accountStatus: 'disabled' }), path: () => `/admin/users/${members.coordinator.userId}` },
};

beforeAll(async () => {
  const { owner, app: database } = inject('database');
  fixtures = new Fixtures(owner);
  demo = await startApp({ database, demoMode: true });
  plain = await startApp({ database });
  orgId = await fixtures.organization('Demo');
  for (const role of ['admin', 'coordinator', 'rescuer'] as const) members[role] = await fixtures.member(orgId, role, 'active', { password: TEST_PASSWORD, profile: 'complete' });
});

afterAll(async () => {
  await demo?.close();
  await plain?.close();
  await fixtures?.close();
});

async function call(app: TestApp, id: keyof typeof CASES, session?: Session): Promise<Response> {
  const endpoint = ENDPOINTS.find((e) => e.id === id)!;
  const { body, path } = CASES[id];
  return fetch(`${app.baseUrl}${path?.() ?? endpoint.path}`, {
    method: endpoint.method,
    headers: { ...(session ? withSession(session) : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body()) : undefined,
  });
}

const sessionFor = (app: TestApp, as: Actor) => (as === 'public' ? Promise.resolve(undefined) : mustLogin(app, members[as].email, TEST_PASSWORD));
const codeOf = async (response: Response) => ErrorResponse.parse(await response.json()).error.code;
const snapshot = () =>
  fixtures.query(
    `SELECT u.id, u.password_hash, u.display_name, u.locale, u.account_status, m.role, o.invite_code FROM users u JOIN memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id WHERE o.id = $1 ORDER BY u.id`,
    [orgId],
  );

describe('DEMO_MODE on', () => {
  it.each([...DEMO_RESTRICTED_OPERATIONS])('%s → 403 DEMO_RESTRICTED and nothing changes', async (id) => {
    const session = await sessionFor(demo, CASES[id].as);
    const before = await snapshot();
    const response = await call(demo, id, session);
    expect(response.status).toBe(ERROR_HTTP.DEMO_RESTRICTED);
    expect(await codeOf(response)).toBe('DEMO_RESTRICTED');
    expect(await snapshot()).toEqual(before);
    expect(demo.mailer.sent).toHaveLength(0);
  });

  it('session, CSRF and role are still checked first', async () => {
    expect(await codeOf(await call(demo, 'rotateInviteCode'))).toBe('UNAUTHENTICATED');
    const coordinator = await mustLogin(demo, members.coordinator.email, TEST_PASSWORD);
    expect(await codeOf(await call(demo, 'rotateInviteCode', coordinator))).toBe('FORBIDDEN');
    expect(await codeOf(await call(demo, 'rotateInviteCode', { ...coordinator, csrf: 'wrong' }))).toBe('CSRF_FAILED');
  });

  const upload = async (app: TestApp, as: 'rescuer' | 'coordinator', purpose: string, content: string) => {
    const form = new FormData();
    form.set('purpose', purpose);
    form.set('file', new Blob([content]), 'x.bin');
    return fetch(`${app.baseUrl}/files`, { method: 'POST', headers: withSession(await mustLogin(app, members[as].email, TEST_PASSWORD)), body: form });
  };
  const GPX =
    '<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg><trkpt lat="42.6" lon="0.1"/><trkpt lat="42.61" lon="0.11"/></trkseg></trk></gpx>';

  it('uploadFile refuses a certificate and still takes a GPX', async () => {
    const refused = await upload(demo, 'rescuer', 'certificate', '%PDF-1.7\nfictitious');
    expect(refused.status).toBe(403);
    expect(await codeOf(refused)).toBe('DEMO_RESTRICTED');
    expect(await fixtures.query(`SELECT 1 FROM files WHERE organization_id = $1 AND purpose = 'certificate'`, [orgId])).toHaveLength(0);

    // El tipo puede llegar después del archivo: también se rechaza.
    const reversed = new FormData();
    reversed.set('file', new Blob(['%PDF-1.7\nfictitious']), 'x.bin');
    reversed.set('purpose', 'certificate');
    const late = await fetch(`${demo.baseUrl}/files`, { method: 'POST', headers: withSession(await mustLogin(demo, members.rescuer.email, TEST_PASSWORD)), body: reversed });
    expect(await codeOf(late)).toBe('DEMO_RESTRICTED');
    expect(await fixtures.query(`SELECT 1 FROM files WHERE organization_id = $1 AND purpose = 'certificate'`, [orgId])).toHaveLength(0);

    const accepted = await upload(demo, 'coordinator', 'route_import', GPX);
    expect(accepted.status).toBe(201);
    FileRef.parse(await accepted.json());
    expect((await upload(plain, 'rescuer', 'certificate', '%PDF-1.7\nfictitious')).status).toBe(201);
  });

  it('wrong passwords never lock a shared account, and a lock from before is ignored', async () => {
    const shared = await fixtures.member(orgId, 'rescuer', 'active', { password: TEST_PASSWORD, profile: 'complete' });
    for (let i = 0; i < 7; i++) expect(await codeOf((await login(demo, shared.email, 'a-wrong-password-1')).response)).toBe('INVALID_CREDENTIALS');
    expect(await fixtures.query(`SELECT failed_logins, locked_until FROM users WHERE id = $1`, [shared.userId])).toEqual([{ failed_logins: 0, locked_until: null }]);
    await fixtures.query(`UPDATE users SET locked_until = now() + interval '10 minutes' WHERE id = $1`, [shared.userId]);
    expect((await login(demo, shared.email, TEST_PASSWORD)).response.status).toBe(200);
  });

  it('getHealth says demoMode: true', async () => {
    expect(await (await fetch(`${demo.baseUrl}/health`)).json()).toMatchObject({ demoMode: true });
  });
});

describe('DEMO_MODE off (the default): nothing is restricted', () => {
  it.each([...DEMO_RESTRICTED_OPERATIONS])('%s never answers DEMO_RESTRICTED', async (id) => {
    const response = await call(plain, id, await sessionFor(plain, CASES[id].as));
    if (response.status >= 400) expect(await codeOf(response)).not.toBe('DEMO_RESTRICTED');
    expect(response.status).not.toBe(403);
    expect(response.status).not.toBe(400); // the body of the case is valid, so the mode is the only thing that stops it
  });

  it('getHealth says demoMode: false', async () => {
    expect(await (await fetch(`${plain.baseUrl}/health`)).json()).toMatchObject({ demoMode: false });
  });
});
