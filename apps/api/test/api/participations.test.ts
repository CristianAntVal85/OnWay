import { randomBytes } from 'node:crypto';
import { AttendanceCandidates, ERROR_HTTP, ErrorResponse, MissionDetail, ParticipationsPage, VolunteerCard, type ErrorCode } from '@onway/contracts';
import type { z } from 'zod';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { mustLogin, startApp, withSession, type Session, type TestApp } from '../support/app.js';
import { Fixtures, TEST_PASSWORD, type Member } from '../support/fixtures.js';

// H6-voluntariado on real PostGIS: what the staff reads and writes of the volunteers and participants of a mission (RF-802 to RF-804,
// RF-208, RN-21, D-35, INV-28, INV-10, INV-11, INV-01). T4 the reads; T5 the writes.
type Mission = z.infer<typeof MissionDetail>;

let app: TestApp;
let fixtures: Fixtures;
const sessions = new Map<string, Session>();

let orgId: string;
let coordinator: Member;
let admin: Member;
let r: Member[]; // r[0]..r[5]: rescuers with a complete profile, an alias and a phone
let teamJaca: string;
let teamHuesca: string;
let archivedTeam: string;
let otherCoordinator: Member;

const withPassword = { password: TEST_PASSWORD };

beforeAll(async () => {
  const { owner, app: appConnection } = inject('database');
  fixtures = new Fixtures(owner);
  app = await startApp({ database: appConnection });
  orgId = await fixtures.organization('Org volunteers');
  coordinator = await fixtures.member(orgId, 'coordinator', 'active', withPassword);
  admin = await fixtures.member(orgId, 'admin', 'active', withPassword);
  r = [];
  for (let i = 0; i < 6; i++) {
    const alias = `vol${'abcdef'[i]}resc`;
    const member = await fixtures.member(orgId, 'rescuer', 'active', { ...withPassword, profile: 'complete', alias });
    const [profile] = await fixtures.query<{ id: string }>(`SELECT id FROM rescuer_profiles WHERE user_id = $1`, [member.userId]);
    await fixtures.query(`UPDATE rescuer_profiles SET full_name = $2 WHERE id = $1`, [profile!.id, `Fictitious Person ${i}`]);
    await fixtures.query(`INSERT INTO rescuer_contact (profile_id, organization_id, phone) VALUES ($1, $2, $3)`, [profile!.id, orgId, `60000000${i}`]);
    r.push(member);
  }
  const [profile0] = await fixtures.query<{ id: string }>(`SELECT id FROM rescuer_profiles WHERE user_id = $1`, [r[0]!.userId]);
  await fixtures.query(`INSERT INTO skills (organization_id, profile_id, name, kind) VALUES ($1, $2, 'Fictitious rope course', 'course')`, [orgId, profile0!.id]);

  teamJaca = await fixtures.team(orgId, 'Volunteers Jaca');
  teamHuesca = await fixtures.team(orgId, 'Volunteers Huesca');
  archivedTeam = await fixtures.team(orgId, 'Volunteers archived');
  await fixtures.query(`UPDATE teams SET locality = 'Jaca' WHERE id = $1`, [teamJaca]);
  await fixtures.query(`UPDATE teams SET locality = 'Huesca' WHERE id = $1`, [teamHuesca]);
  await fixtures.addToTeam(teamJaca, r[0]!);
  await fixtures.addToTeam(teamJaca, r[1]!);
  await fixtures.addToTeam(teamHuesca, r[1]!);
  await fixtures.addToTeam(archivedTeam, r[2]!);
  await fixtures.query(`UPDATE teams SET status = 'archived' WHERE id = $1`, [archivedTeam]);

  const otherOrg = await fixtures.organization('Org volunteers other');
  otherCoordinator = await fixtures.member(otherOrg, 'coordinator', 'active', withPassword);
});

afterAll(async () => {
  await app?.close();
  await fixtures?.close();
});

async function call(member: Member, method: string, path: string, body?: unknown): Promise<Response> {
  if (!sessions.has(member.userId)) sessions.set(member.userId, await mustLogin(app, member.email, TEST_PASSWORD));
  const session = sessions.get(member.userId)!;
  return fetch(`${app.baseUrl}${path}`, {
    method,
    headers: { ...withSession(session, method !== 'GET'), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function expectError(response: Response, code: ErrorCode) {
  const parsed = ErrorResponse.parse(await response.json());
  expect(response.status).toBe(ERROR_HTTP[code]);
  expect(parsed.error.code).toBe(code);
  return parsed.error;
}

async function mission(state: 'planning' | 'active' = 'active', by: Member = coordinator): Promise<Mission> {
  const created = await call(by, 'POST', '/missions', { name: `Volunteers ${randomBytes(4).toString('hex')}`, target: { source: 'map', lat: 42.6, lon: 0.65 } });
  expect(created.status).toBe(201);
  const current = MissionDetail.parse(await created.json());
  if (state === 'planning') return current;
  return MissionDetail.parse(await (await call(by, 'POST', `/missions/${current.id}/activate`, { confirmWithoutValidatedRoute: true })).json());
}

const participate = (m: Mission, member: Member, status: 'pending' | 'accepted' | 'not_selected' | 'withdrawn' | 'removed', offeredAt?: string) =>
  fixtures.participation(m.id, member, status, coordinator.userId, offeredAt ? { offeredAt } : {});

const inbox = async (member: Member, m: Mission, query = '') => {
  const response = await call(member, 'GET', `/missions/${m.id}/participations${query}`);
  expect(response.status).toBe(200);
  return ParticipationsPage.parse(await response.json());
};

describe('listParticipations (RF-803, RN-21, D-35)', () => {
  let m: Mission;
  beforeAll(async () => {
    m = await mission();
    await participate(m, r[0]!, 'pending', '2026-11-01T10:00:00Z');
    await participate(m, r[1]!, 'pending', '2026-11-02T10:00:00Z');
    await participate(m, r[2]!, 'accepted');
    await participate(m, r[3]!, 'not_selected');
    await participate(m, r[4]!, 'withdrawn');
    await participate(m, r[5]!, 'removed');
  });

  it('opens on the pending ones, newest offer first, each row with only alias, active teams, status and dates', async () => {
    const response = await call(coordinator, 'GET', `/missions/${m.id}/participations`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const text = await response.clone().text();
    const page = ParticipationsPage.parse(await response.json());
    expect(page.items.map((i) => i.alias)).toEqual(['volbresc', 'volaresc']);
    expect(page.counts).toEqual({ pending: 2, accepted: 1, notSelected: 1 }); // withdrawn and removed are not listed
    expect(page.total).toBe(2);
    expect(Object.keys(page.items[0]!).sort()).toEqual(['alias', 'decidedAt', 'id', 'offeredAt', 'origin', 'status', 'teams', 'userId']);
    expect(page.items[0]!.teams.map((t) => t.locality).sort()).toEqual(['Huesca', 'Jaca']);
    expect(page.items[1]!.teams.map((t) => t.locality)).toEqual(['Jaca']);
    // RN-21 and D-35: no name, no contact
    expect(text).not.toMatch(/Fictitious|@example\.org|60000000|phone|email|document|address/);
  });

  it('the tabs, team, locality, alias search and pages', async () => {
    expect((await inbox(coordinator, m, '?status=accepted')).items.map((i) => i.alias)).toEqual(['volcresc']); // the archived team does not show
    expect((await inbox(coordinator, m, '?status=accepted')).items[0]!.teams).toEqual([]);
    expect((await inbox(coordinator, m, '?status=not_selected')).items.map((i) => i.alias)).toEqual(['voldresc']);
    expect((await inbox(coordinator, m, `?teamId=${teamHuesca}`)).items.map((i) => i.alias)).toEqual(['volbresc']);
    expect((await inbox(coordinator, m, `?teamId=${archivedTeam}&status=accepted`)).total).toBe(0);
    expect((await inbox(coordinator, m, '?locality=JACA')).items.map((i) => i.alias)).toEqual(['volbresc', 'volaresc']);
    expect((await inbox(coordinator, m, '?q=ARES')).items.map((i) => i.alias)).toEqual(['volaresc']);
    expect((await inbox(coordinator, m, '?q=Fictitious')).total).toBe(0); // the name is not searchable: it is not in the list
    const second = await inbox(coordinator, m, '?pageSize=1&page=2');
    expect(second).toMatchObject({ page: 2, pageSize: 1, total: 2 });
    expect(second.items.map((i) => i.alias)).toEqual(['volaresc']);
  });

  it('the administrator reads it too; a rescuer gets 403; another organization or no mission, 404 (INV-01)', async () => {
    expect((await inbox(admin, m)).total).toBe(2);
    await expectError(await call(r[0]!, 'GET', `/missions/${m.id}/participations`), 'FORBIDDEN');
    await expectError(await call(otherCoordinator, 'GET', `/missions/${m.id}/participations`), 'NOT_FOUND');
    await expectError(await call(coordinator, 'GET', '/missions/00000000-0000-4000-8000-000000000000/participations'), 'NOT_FOUND');
  });
});

describe('getParticipationCard (RF-803, INV-28, D-35)', () => {
  let m: Mission;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    m = await mission();
    ids.pending = await participate(m, r[0]!, 'pending');
    ids.accepted = await participate(m, r[1]!, 'accepted');
    ids.notSelected = await participate(m, r[2]!, 'not_selected');
    ids.withdrawn = await participate(m, r[3]!, 'withdrawn');
    ids.removed = await participate(m, r[4]!, 'removed');
    // r[2] has an accepted participation elsewhere: the policy would let the coordinator read the phone, the card must not
    await participate(await mission(), r[2]!, 'accepted');
  });

  const card = async (member: Member, participationId: string) => {
    const response = await call(member, 'GET', `/missions/${m.id}/participations/${participationId}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    return VolunteerCard.parse(await response.json());
  };

  it('a pending volunteer: real name, skills and contact; never document, address nor history', async () => {
    const response = await call(coordinator, 'GET', `/missions/${m.id}/participations/${ids.pending}`);
    const text = await response.clone().text();
    const result = VolunteerCard.parse(await response.json());
    expect(result.fullName).toBe('Fictitious Person 0');
    expect(result.participation).toMatchObject({ alias: 'volaresc', status: 'pending' });
    expect(result.skills.map((s) => s.name)).toEqual(['Fictitious rope course']);
    expect(result.contact).toEqual({ phone: '600000000', email: r[0]!.email });
    expect(text).not.toMatch(/document|address|history|street/i);
  });

  it('an accepted one has contact; a not selected one has none, though it has an accepted participation elsewhere (INV-28)', async () => {
    expect((await card(coordinator, ids.accepted!)).contact).toEqual({ phone: '600000001', email: r[1]!.email });
    const notSelected = await card(coordinator, ids.notSelected!);
    expect(notSelected.contact).toBeNull();
    expect(notSelected.fullName).toBe('Fictitious Person 2');
  });

  it('withdrawn and removed participations are not there (404), nor one of another mission or organization', async () => {
    await expectError(await call(coordinator, 'GET', `/missions/${m.id}/participations/${ids.withdrawn}`), 'NOT_FOUND');
    await expectError(await call(coordinator, 'GET', `/missions/${m.id}/participations/${ids.removed}`), 'NOT_FOUND');
    const other = await mission();
    await expectError(await call(coordinator, 'GET', `/missions/${other.id}/participations/${ids.pending}`), 'NOT_FOUND');
    await expectError(await call(otherCoordinator, 'GET', `/missions/${m.id}/participations/${ids.pending}`), 'NOT_FOUND');
  });

  it('the administrator reads the card; a rescuer gets 403', async () => {
    expect((await card(admin, ids.pending!)).contact).toEqual({ phone: '600000000', email: r[0]!.email });
    await expectError(await call(r[0]!, 'GET', `/missions/${m.id}/participations/${ids.pending}`), 'FORBIDDEN');
  });
});

describe('listAttendanceCandidates (RF-208)', () => {
  it('the accepted ones by alias, with their active teams; nothing personal', async () => {
    const m = await mission();
    await participate(m, r[1]!, 'accepted');
    await participate(m, r[0]!, 'accepted');
    await participate(m, r[2]!, 'pending');
    await participate(m, r[3]!, 'removed');
    const response = await call(coordinator, 'GET', `/missions/${m.id}/attendance-candidates`);
    expect(response.status).toBe(200);
    const text = await response.clone().text();
    const result = AttendanceCandidates.parse(await response.json());
    expect(result.items.map((i) => i.alias)).toEqual(['volaresc', 'volbresc']);
    expect(result.items[1]!.teams.map((t) => t.locality).sort()).toEqual(['Huesca', 'Jaca']);
    expect(text).not.toMatch(/Fictitious|@example\.org|60000000/);
  });

  it('only the coordinator (MISSION_WRITERS): the administrator and the rescuer get 403; another organization, 404', async () => {
    const m = await mission();
    await expectError(await call(admin, 'GET', `/missions/${m.id}/attendance-candidates`), 'FORBIDDEN');
    await expectError(await call(r[0]!, 'GET', `/missions/${m.id}/attendance-candidates`), 'FORBIDDEN');
    await expectError(await call(otherCoordinator, 'GET', `/missions/${m.id}/attendance-candidates`), 'NOT_FOUND');
  });
});
