import { ENDPOINTS, ERROR_HTTP, ErrorResponse, MILESTONES } from '@onway/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { nestPath } from '../../src/common/operation.js';
import { Fixtures } from '../support/fixtures.js';
import { mountedRoutes, mustLogin, startApp, withSession, type TestApp } from '../support/app.js';
import { TEST_PASSWORD } from '../support/fixtures.js';
import { TestOnlyController } from '../support/test-controllers.js';

/**
 * Operations built so far: the 44 of H0 to H3 (`deleteRoute`, issue #17, and `updateRoute`, route names change, included) and the 9 of H4 (52). AC-02 compares the routes Express mounts with this list plus
 * `ACCESS_BUILT`.
 */
const BUILT = [
  'getHealth',
  'login',
  'logout',
  'getMe',
  'getOrganization', // H0
  'listCoordinators',
  'listMissions',
  'createMission',
  'getMission',
  'updateMission',
  'listMissionHistory', // H1-T2
  'activateMission',
  'closeMission',
  'reopenMission',
  'duplicateMission',
  'createMissionPoint',
  'updateMissionPoint',
  'deleteMissionPoint',
  'listMyMissions',
  'getMyMission', // H1-T3
  'geocode',
  'getElevation', // H1-T4
  'getEnvironment', // H1-T5
  'uploadFile', // H2-T3
  'previewRouteImport',
  'importMissionPoints', // H2-T4
  'createRoute',
  'createRouteVersion',
  'deriveRoute',
  'validateRouteVersion',
  'archiveRoute', // H2-T5
  'deleteRoute', // issue #17
  'updateRoute', // route names change, T4
  'listRoutes',
  'getRoute',
  'getRouteVersion',
  'exportRoute',
  'exportRoutes', // H2-T6
  'listAvoidZones',
  'createAvoidZone',
  'deleteAvoidZone', // H3-T4
  'snapRoute', // H3-T5
  'getJob', // H3-T6
  'generateRoutes', // H3-T7
  'listMissionRoutes',
  'getMissionRouteGeometry', // H4-T1
  'addMissionRoutes',
  'updateMissionRoute',
  'removeMissionRoute', // H4-T2
  'exportMissionRoutes',
  'listMyMissionRoutes',
  'getMyMissionRouteGeometry',
  'exportMyMissionRoutes', // H4-T3
];

/**
 * The 7 operations of the H5-acceso scope change (issue #9). They keep `x-milestone: H5`, and no other operation of H5 may be mounted
 * in this change. Each task (T3 to T5) appends the ids it mounts to `ACCESS_BUILT`; nothing else in AC-02 needs to change.
 */
const ACCESS_OPERATIONS = ['register', 'forgotPassword', 'resetPassword', 'listSignupRequests', 'decideSignupRequests', 'getInviteCode', 'rotateInviteCode'];
const ACCESS_BUILT: string[] = ['register', 'forgotPassword', 'resetPassword', 'listSignupRequests', 'decideSignupRequests', 'getInviteCode', 'rotateInviteCode']; // T3 to T5

/**
 * The 5 operations of H5-perfil, the first of the three parts of the rest of H5 (doc 07, 2026-11-22). They keep `x-milestone: H5`;
 * each task (T3 to T5) appends the ids it mounts to `PROFILE_BUILT`.
 */
const PROFILE_OPERATIONS = ['getMyProfile', 'updateMyProfile', 'getMySensitive', 'updateMe', 'changePassword'];
const PROFILE_BUILT: string[] = ['getMyProfile', 'getMySensitive', 'updateMyProfile', 'updateMe', 'changePassword']; // T3 to T5

/**
 * The 6 operations of H5-habilidades, the second part (plan, D-S1: `openCertificate` is new). Each task appends the ids it mounts to
 * `SKILLS_BUILT`: T3 the four of «mis cursos y habilidades», T4 the two of the certificate.
 */
const SKILLS_OPERATIONS = ['listMySkills', 'createMySkill', 'updateMySkill', 'deleteMySkill', 'getCertificateLink', 'openCertificate'];
const SKILLS_BUILT: string[] = ['listMySkills', 'createMySkill', 'updateMySkill', 'deleteMySkill', 'getCertificateLink', 'openCertificate']; // T3 and T4

/**
 * The 3 operations of H5-usuarios, the third part. T3 mounts the two reads, T4 `updateUser`.
 */
const USERS_OPERATIONS = ['listUsers', 'getUser', 'updateUser'];
const USERS_BUILT: string[] = ['listUsers', 'getUser', 'updateUser'];

/**
 * The 7 operations of H5-equipos, the last part (`listRescuers` moved from H6 to H5). T3 mounts the 6 of teams, T4 `listRescuers`.
 */
const TEAMS_OPERATIONS = ['listTeams', 'createTeam', 'getTeam', 'updateTeam', 'addTeamMembers', 'removeTeamMember', 'listRescuers'];
const TEAMS_BUILT: string[] = ['listTeams', 'createTeam', 'getTeam', 'updateTeam', 'addTeamMembers', 'removeTeamMember', 'listRescuers'];
const BUILT_IN_H5 = [...ACCESS_BUILT, ...PROFILE_BUILT, ...SKILLS_BUILT, ...USERS_BUILT, ...TEAMS_BUILT];

/**
 * The 9 operations of H6-voluntariado, the first of the two parts of H6 (doc 07, 2026-12-05). They keep `x-milestone: H6`; each task
 * appends the ids it mounts: T3 offering and withdrawing, T4 the staff's reads, T5 the staff's writes.
 */
const VOLUNTEERING_OPERATIONS = [
  'offerToMission',
  'withdrawOffer',
  'listParticipations',
  'getParticipationCard',
  'listAttendanceCandidates',
  'bulkParticipations',
  'addParticipants',
  'addMissionTeams',
  'removeMissionTeam',
];
const VOLUNTEERING_BUILT: string[] = [...VOLUNTEERING_OPERATIONS]; // T3, T4, T5: all of them

/**
 * The 7 operations of H6-privacidad, the second part of H6. Each task appends the ids it mounts: T4 the rescuer's history and access
 * log, T5 the export and the deletion, T6 the administrator's three.
 */
const PRIVACY_OPERATIONS = ['listMyHistory', 'listMyAccessLog', 'exportMyData', 'deleteMyData', 'readUserSensitive', 'listUserHistory', 'listAuditLog'];
const PRIVACY_BUILT: string[] = ['listMyHistory', 'listMyAccessLog', 'exportMyData', 'deleteMyData'];

const MOUNTED_IDS = [...BUILT, ...BUILT_IN_H5, ...VOLUNTEERING_BUILT, ...PRIVACY_BUILT];
const routeOf = (e: { method: string; path: string }) => `${e.method} /api/v1${nestPath(e.path)}`;

let real: TestApp;
let stubbed: TestApp;
let fixtures: Fixtures;

beforeAll(async () => {
  const { owner, app } = inject('database');
  fixtures = new Fixtures(owner);
  real = await startApp({ database: app });
  stubbed = await startApp({ database: app, extraControllers: [TestOnlyController] });
});

afterAll(async () => {
  await real?.close();
  await stubbed?.close();
  await fixtures?.close();
});

async function expectError(response: Response, code: keyof typeof ERROR_HTTP) {
  const body = await response.json();
  const parsed = ErrorResponse.parse(body); // AC-05 / AC-16: the single error format, no extra fields
  expect(response.status).toBe(ERROR_HTTP[code]);
  expect(parsed.error.code).toBe(code);
  expect(parsed.error.requestId).toBeTruthy();
  expect(response.headers.get('x-request-id')).toBe(parsed.error.requestId);
  return parsed;
}

describe('routes come from the registry (AC-02, rule 7)', () => {
  it('mounts the 44 operations of H0 to H3, the 9 of H4 and the access ones built so far, and all of them are in the registry', () => {
    const before = ENDPOINTS.filter((e) => ['H0', 'H1', 'H2', 'H3'].includes(e.milestone)).map((e) => e.id);
    expect(before).toHaveLength(44);
    const ofH4 = ENDPOINTS.filter((e) => e.milestone === 'H4').map((e) => e.id);
    expect(ofH4).toHaveLength(9);
    expect([...BUILT].sort()).toEqual([...before, ...ofH4].sort());
    // The access scope of H5 is exactly these 7 registry operations, all of them marked H5; the ones built so far are a subset.
    const ofH5 = ENDPOINTS.filter((e) => e.milestone === 'H5').map((e) => e.id);
    expect(ACCESS_OPERATIONS).toHaveLength(7);
    expect(ACCESS_OPERATIONS.filter((id) => !ofH5.includes(id))).toEqual([]);
    expect(ACCESS_BUILT.filter((id) => !ACCESS_OPERATIONS.includes(id))).toEqual([]);
    expect(PROFILE_OPERATIONS.filter((id) => !ofH5.includes(id))).toEqual([]);
    expect(PROFILE_BUILT.filter((id) => !PROFILE_OPERATIONS.includes(id))).toEqual([]);
    expect(SKILLS_OPERATIONS.filter((id) => !ofH5.includes(id))).toEqual([]);
    expect(SKILLS_BUILT.filter((id) => !SKILLS_OPERATIONS.includes(id))).toEqual([]);
    expect(USERS_OPERATIONS.filter((id) => !ofH5.includes(id))).toEqual([]);
    expect(USERS_BUILT.filter((id) => !USERS_OPERATIONS.includes(id))).toEqual([]);
    expect(TEAMS_OPERATIONS.filter((id) => !ofH5.includes(id))).toEqual([]);
    expect(TEAMS_BUILT.filter((id) => !TEAMS_OPERATIONS.includes(id))).toEqual([]);
    const ofH6 = ENDPOINTS.filter((e) => e.milestone === 'H6').map((e) => e.id);
    expect(VOLUNTEERING_OPERATIONS.filter((id) => !ofH6.includes(id))).toEqual([]);
    expect(VOLUNTEERING_BUILT.filter((id) => !VOLUNTEERING_OPERATIONS.includes(id))).toEqual([]);
    expect(PRIVACY_OPERATIONS.filter((id) => !ofH6.includes(id))).toEqual([]);
    expect(PRIVACY_BUILT.filter((id) => !PRIVACY_OPERATIONS.includes(id))).toEqual([]);
    expect([...VOLUNTEERING_OPERATIONS, ...PRIVACY_OPERATIONS].sort()).toEqual([...ofH6].sort()); // H6 is exactly its two parts
    expect(MOUNTED_IDS).toHaveLength(53 + BUILT_IN_H5.length + VOLUNTEERING_BUILT.length + PRIVACY_BUILT.length);
    expect(new Set(MOUNTED_IDS).size).toBe(MOUNTED_IDS.length);
  });

  it('mounts exactly the operations built so far, and all of them are in the registry', () => {
    const expected = ENDPOINTS.filter((e) => MOUNTED_IDS.includes(e.id)).map(routeOf);
    expect(expected).toHaveLength(MOUNTED_IDS.length);
    expect(mountedRoutes(real.app)).toEqual(expected.sort());
  });

  it('mounts nothing of H5 or H6 beyond what is built, nor of a later milestone, test controllers included', () => {
    const outside = ENDPOINTS.filter(
      (e) =>
        MILESTONES.indexOf(e.milestone) >= MILESTONES.indexOf('H5') &&
        !ACCESS_OPERATIONS.includes(e.id) &&
        !PROFILE_OPERATIONS.includes(e.id) &&
        !SKILLS_OPERATIONS.includes(e.id) &&
        !USERS_OPERATIONS.includes(e.id) &&
        !TEAMS_OPERATIONS.includes(e.id) &&
        !VOLUNTEERING_OPERATIONS.includes(e.id) &&
        !PRIVACY_BUILT.includes(e.id),
    );
    expect(outside.filter((e) => e.milestone === 'H5')).toHaveLength(0);
    expect(outside.filter((e) => e.milestone === 'H6')).toHaveLength(PRIVACY_OPERATIONS.length - PRIVACY_BUILT.length); // H6-privacidad still to build
    expect(outside).toHaveLength(2 + PRIVACY_OPERATIONS.length - PRIVACY_BUILT.length);
    const mounted = new Set([...mountedRoutes(real.app), ...mountedRoutes(stubbed.app)]);
    expect(outside.map(routeOf).filter((route) => mounted.has(route))).toEqual([]);
  });

  it('refuses at load time to mount an operation of a later milestone', async () => {
    const { Controller } = await import('@nestjs/common');
    const { Operation } = await import('../../src/common/operation.js');
    expect(() => {
      class Later {
        listNearRoutes() {}
      }
      Controller()(Later);
      Operation('listNearRoutes')(Later.prototype, 'listNearRoutes', Object.getOwnPropertyDescriptor(Later.prototype, 'listNearRoutes')!);
    }).toThrow(/belongs to H8, but the milestone in progress is H6/);
    expect(() => Operation('doesNotExist' as never)).toThrow(/not in the ENDPOINTS registry/);
  });

  it('answers a registry route that is not mounted yet with 404 NOT_FOUND in the error format', async () => {
    await expectError(await fetch(`${real.baseUrl}/routes/00000000-0000-4000-8000-000000000000/adapt`, { method: 'POST' }), 'NOT_FOUND'); // adaptRoute, H9
    await expectError(await fetch(`${real.baseUrl}/nothing-here`), 'NOT_FOUND');
    await expectError(await fetch(`${real.baseUrl}/health`, { method: 'POST' }), 'NOT_FOUND');
  });

  it('answers every operation of H5 that is not mounted (what is left of H5-equipos) with 404 NOT_FOUND', async () => {
    const unmounted = ENDPOINTS.filter((e) => e.milestone === 'H5' && !MOUNTED_IDS.includes(e.id));
    expect(unmounted).toHaveLength(28 - BUILT_IN_H5.length);
    const someId = '00000000-0000-4000-8000-000000000000';
    for (const e of unmounted) {
      const url = `${real.baseUrl}${e.path.replace(/\{[^}]+\}/g, someId)}`;
      const response = await fetch(url, { method: e.method, headers: e.method === 'GET' ? {} : { 'content-type': 'application/json' }, body: e.method === 'GET' ? undefined : '{}' });
      await expectError(response, 'NOT_FOUND');
    }
  });
});

describe('getHealth (D-H0-12)', () => {
  it('answers 200 without a session and the body validates against its schema', async () => {
    const response = await fetch(`${real.baseUrl}/health`);
    expect(response.status).toBe(200);
    const schema = ENDPOINTS.find((e) => e.id === 'getHealth')!.response.schema!;
    const body = schema.parse(await response.json());
    expect(body).toEqual({ status: 'ok', checks: { database: true, routingEngine: false, weatherProvider: true } });
  });

  it('works with no cookies and does not touch business tables (anonymous transaction)', async () => {
    const response = await fetch(`${real.baseUrl}/health`, { headers: { cookie: 'onway_session=whatever' } });
    expect(response.status).toBe(200);
  });
});

describe('request id', () => {
  it('is generated, echoed in the header and repeated in errors', async () => {
    const ok = await fetch(`${real.baseUrl}/health`);
    expect(ok.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    const error = await expectError(await fetch(`${real.baseUrl}/nope`), 'NOT_FOUND');
    expect(error.error.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps a well-formed id sent by the caller and replaces a malformed one', async () => {
    const kept = await fetch(`${real.baseUrl}/nope`, { headers: { 'x-request-id': 'caller-request-0001' } });
    expect((await expectError(kept, 'NOT_FOUND')).error.requestId).toBe('caller-request-0001');
    const replaced = await fetch(`${real.baseUrl}/nope`, { headers: { 'x-request-id': 'bad id <script>' } });
    expect((await expectError(replaced, 'NOT_FOUND')).error.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('validation from the registry (D-H0-06, AC-16)', () => {
  const post = (body: string, headers: Record<string, string> = {}) => fetch(`${real.baseUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

  it('rejects an invalid body with 400 VALIDATION_FAILED and issues', async () => {
    const parsed = await expectError(await post(JSON.stringify({ email: 'not-an-email' })), 'VALIDATION_FAILED');
    const issues = (parsed.error.details as { issues: { path: string; code: string; message: string }[] }).issues;
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.map((i) => i.path)).toContain('email');
    expect(issues.map((i) => i.path)).toContain('password');
    for (const issue of issues) expect(Object.keys(issue).sort()).toEqual(['code', 'message', 'path']);
  });

  it('rejects an unknown field in the request (strict objects): a client cannot ask for a role', async () => {
    const parsed = await expectError(await post(JSON.stringify({ email: 'a@example.org', password: 'x', role: 'admin' })), 'VALIDATION_FAILED');
    expect(JSON.stringify(parsed.error.details)).toContain('role');
  });

  it('rejects a body that is not JSON with VALIDATION_FAILED, not an HTML page', async () => {
    await expectError(await post('{"email": '), 'VALIDATION_FAILED');
  });

  it('answers 413 FILE_TOO_LARGE when the body exceeds the limit', async () => {
    await expectError(await post(JSON.stringify({ email: 'a@example.org', password: 'x'.repeat(3_000_000) })), 'FILE_TOO_LARGE');
  });

  it('hands the handler the parsed body when it is valid (the email arrives lower-cased)', async () => {
    const org = await fixtures.organization('Parsed');
    const member = await fixtures.member(org, 'coordinator', 'active', { password: TEST_PASSWORD });
    const response = await post(JSON.stringify({ email: member.email.toUpperCase(), password: TEST_PASSWORD }));
    expect(response.status).toBe(200);
  });
});

describe('guard and response checks (RF-103 base, AC-16)', () => {
  it('refuses a non-public operation with no session: 401 UNAUTHENTICATED', async () => {
    await expectError(await fetch(`${stubbed.baseUrl}/auth/me`), 'UNAUTHENTICATED');
    await expectError(await fetch(`${stubbed.baseUrl}/test-only/staff`), 'UNAUTHENTICATED');
  });

  it('runs the handler inside the session’s transaction with app.org_id, app.user_id and app.role fixed', async () => {
    const org = await fixtures.fullOrganization('Context');
    const coordinator = await fixtures.member(org.orgId, 'coordinator', 'active', { password: TEST_PASSWORD });
    const session = await mustLogin(stubbed, coordinator.email, TEST_PASSWORD);
    const response = await fetch(`${stubbed.baseUrl}/test-only/context`, { headers: withSession(session) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ orgId: org.orgId, userId: coordinator.userId, role: 'coordinator', visibleMemberships: 4, visibleUsers: 4 });
  });

  it('turns a response that does not match its contract into 500 INTERNAL with no details', async () => {
    const org = await fixtures.organization('BadResponse');
    const admin = await fixtures.member(org, 'admin', 'active', { password: TEST_PASSWORD });
    const session = await mustLogin(stubbed, admin.email, TEST_PASSWORD);
    const parsed = await expectError(await fetch(`${stubbed.baseUrl}/test-only/bad-response`, { headers: withSession(session) }), 'INTERNAL');
    expect(parsed.error.details).toBeUndefined();
    expect(JSON.stringify(parsed)).not.toContain('not in the contract');
  });
});
