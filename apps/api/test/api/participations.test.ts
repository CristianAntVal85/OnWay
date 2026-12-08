import { randomBytes } from 'node:crypto';
import {
  AddParticipantsResponse,
  AttendanceCandidates,
  BulkParticipationResponse,
  ERROR_HTTP,
  ErrorResponse,
  MissionDetail,
  MissionHistoryPage,
  ParticipationsPage,
  VolunteerCard,
  type ErrorCode,
} from '@onway/contracts';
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
let otherRescuer: Member;
let otherTeam: string;
let incomplete: Member;
let disabled: Member;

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
  incomplete = await fixtures.member(orgId, 'rescuer', 'active', withPassword);
  disabled = await fixtures.member(orgId, 'rescuer', 'disabled', { profile: 'complete', alias: true });

  const otherOrg = await fixtures.organization('Org volunteers other');
  otherCoordinator = await fixtures.member(otherOrg, 'coordinator', 'active', withPassword);
  otherRescuer = await fixtures.member(otherOrg, 'rescuer', 'active', { profile: 'complete', alias: true });
  otherTeam = await fixtures.team(otherOrg, 'Other team');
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
    expect(Object.keys(page.items[0]!).sort()).toEqual(['alias', 'anonymized', 'decidedAt', 'id', 'offeredAt', 'origin', 'status', 'teams', 'userId']);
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

// ---------------------------------------------------------------- T5: the writes

const statusOf = async (participationId: string) => (await fixtures.query<{ status: string }>(`SELECT status::text FROM participations WHERE id = $1`, [participationId]))[0]!.status;
const rowOf = async (m: Mission, member: Member) =>
  (
    await fixtures.query<{ status: string; origin: string; via_team_id: string | null }>(`SELECT status::text, origin::text, via_team_id FROM participations WHERE mission_id = $1 AND user_id = $2`, [
      m.id,
      member.userId,
    ])
  )[0];
const historyOf = (m: Mission) =>
  fixtures.query<{ action: string; detail: Record<string, unknown> }>(
    `SELECT action, detail FROM audit_log WHERE entity_type = 'mission' AND entity_id = $1 AND (action LIKE 'participation_%' OR action LIKE 'team_%') ORDER BY id`,
    [m.id],
  );
const bulk = async (m: Mission, body: unknown, member: Member = coordinator) => call(member, 'POST', `/missions/${m.id}/participations/bulk`, body);
const bulkOk = async (m: Mission, body: unknown) => {
  const response = await bulk(m, body);
  expect(response.status).toBe(200);
  return BulkParticipationResponse.parse(await response.json());
};
const closeMission = (m: Mission, attendance: unknown[] = []) => call(coordinator, 'POST', `/missions/${m.id}/close`, { attendance });

describe('bulkParticipations (RF-803, D-V3 to D-V5, INV-10)', () => {
  it('each action changes only the rows in its starting state; the rest are skipped with their reason', async () => {
    const m = await mission();
    const ids = {
      pending: await participate(m, r[0]!, 'pending'),
      accepted: await participate(m, r[1]!, 'accepted'),
      notSelected: await participate(m, r[2]!, 'not_selected'),
      withdrawn: await participate(m, r[3]!, 'withdrawn'),
    };
    const all = Object.values(ids);
    const missing = '00000000-0000-4000-8000-000000000000';

    const accepted = await bulkOk(m, { action: 'accept', selection: { mode: 'ids', ids: [...all, missing] } });
    expect(accepted.affected).toBe(1);
    expect(accepted.skipped).toEqual(
      expect.arrayContaining([
        { id: missing, reason: 'not_found' },
        { id: ids.accepted, reason: 'state_changed' },
        { id: ids.notSelected, reason: 'state_changed' },
        { id: ids.withdrawn, reason: 'state_changed' }, // nobody accepts who withdrew
      ]),
    );
    expect(await statusOf(ids.pending)).toBe('accepted');

    const reconsidered = await bulkOk(m, { action: 'reconsider', selection: { mode: 'ids', ids: all } });
    expect(reconsidered.affected).toBe(1);
    expect(await statusOf(ids.notSelected)).toBe('pending');
    const rejected = await bulkOk(m, { action: 'reject', selection: { mode: 'ids', ids: all } });
    expect(rejected.affected).toBe(1);
    expect(await statusOf(ids.notSelected)).toBe('not_selected');

    expect((await historyOf(m)).map((h) => [h.action, h.detail])).toEqual([
      ['participation_accepted', { count: 1 }],
      ['participation_reconsidered', { count: 1 }],
      ['participation_rejected', { count: 1 }],
    ]);
  });

  it('remove takes only the accepted ones (D-V3), with the number confirmed; undoing accepts them again without their attendance (D-V4)', async () => {
    const m = await mission();
    const a1 = await participate(m, r[0]!, 'accepted');
    const a2 = await participate(m, r[1]!, 'accepted');
    const rejected = await participate(m, r[2]!, 'not_selected');
    await fixtures.query(`UPDATE participations SET participated = true, attendance_confirmed_by = $2, attendance_confirmed_at = now() WHERE id = $1`, [a1, coordinator.userId]);

    // a wrong count changes nothing
    await expectError(await bulk(m, { action: 'remove', selection: { mode: 'ids', ids: [a1, a2, rejected] }, expectedCount: 3 }), 'STALE_RESOURCE');
    expect([await statusOf(a1), await statusOf(a2)]).toEqual(['accepted', 'accepted']);
    // without the count, the contract refuses it
    await expectError(await bulk(m, { action: 'remove', selection: { mode: 'ids', ids: [a1] } }), 'VALIDATION_FAILED');

    const removed = await bulkOk(m, { action: 'remove', selection: { mode: 'ids', ids: [a1, a2, rejected] }, expectedCount: 2 });
    expect(removed).toEqual({ affected: 2, skipped: [{ id: rejected, reason: 'state_changed' }] });
    expect([await statusOf(a1), await statusOf(a2), await statusOf(rejected)]).toEqual(['removed', 'removed', 'not_selected']);

    const undone = await bulkOk(m, { action: 'accept', selection: { mode: 'ids', ids: [a1, a2] } });
    expect(undone.affected).toBe(2);
    const rows = await fixtures.query<{ status: string; participated: boolean | null }>(`SELECT status::text, participated FROM participations WHERE id = ANY($1::uuid[]) ORDER BY id`, [[a1, a2]]);
    expect(rows.every((row) => row.status === 'accepted' && row.participated === null)).toBe(true);
  });

  it('mode filter acts on the same set the inbox shows for that filter, minus exceptIds', async () => {
    const m = await mission();
    const jacaPending = [await participate(m, r[0]!, 'pending'), await participate(m, r[1]!, 'pending')];
    const elsewhere = await participate(m, r[2]!, 'pending');
    const shown = await inbox(coordinator, m, `?teamId=${teamJaca}`);
    expect(shown.items.map((i) => i.id).sort()).toEqual([...jacaPending].sort());

    const result = await bulkOk(m, { action: 'accept', selection: { mode: 'filter', filter: { status: 'pending', teamId: teamJaca }, exceptIds: [jacaPending[1]] } });
    expect(result).toEqual({ affected: 1, skipped: [] });
    expect([await statusOf(jacaPending[0]!), await statusOf(jacaPending[1]!), await statusOf(elsewhere)]).toEqual(['accepted', 'pending', 'pending']);

    // the whole tab, as «select the N results»: total of the inbox = affected + skipped
    const pendingTotal = (await inbox(coordinator, m)).total;
    const all = await bulkOk(m, { action: 'reject', selection: { mode: 'filter', filter: { status: 'pending' }, exceptIds: [] } });
    expect(all.affected + all.skipped.length).toBe(pendingTotal);
  });

  it('an offer withdrawn in between is skipped, not accepted', async () => {
    const m = await mission();
    const id = await participate(m, r[0]!, 'pending');
    const withdrawn = await call(r[0]!, 'DELETE', `/my/missions/${m.id}/offer`);
    expect(withdrawn.status).toBe(200);
    const result = await bulkOk(m, { action: 'accept', selection: { mode: 'ids', ids: [id] } });
    expect(result).toEqual({ affected: 0, skipped: [{ id, reason: 'state_changed' }] });
    expect(await historyOf(m)).toEqual([{ action: 'participation_withdrawn', detail: {} }]); // nothing changed, no line
  });

  it('only the coordinator: the administrator and the rescuer get 403 (INV-10); a closed mission is MISSION_CLOSED (INV-11); another organization, 404', async () => {
    const m = await mission();
    const id = await participate(m, r[0]!, 'pending');
    const body = { action: 'accept', selection: { mode: 'ids', ids: [id] } };
    await expectError(await bulk(m, body, admin), 'FORBIDDEN');
    await expectError(await bulk(m, body, r[0]!), 'FORBIDDEN');
    await expectError(await bulk(m, body, otherCoordinator), 'NOT_FOUND');
    expect((await closeMission(m)).status).toBe(200);
    await expectError(await bulk(m, body), 'MISSION_CLOSED');
    expect(await statusOf(id)).toBe('pending');
  });
});

describe('addParticipants (RF-804, D-V6, D-V7)', () => {
  const add = (m: Mission, userIds: string[], member: Member = coordinator) => call(member, 'POST', `/missions/${m.id}/participations`, { userIds });

  it('new people enter as Accepted; Pending, Not selected and Removed become Accepted; Accepted and Withdrawn stay', async () => {
    const m = await mission('planning'); // it can be prepared before activating
    const active = await mission(); // r[0] has nothing in it
    await participate(active, r[1]!, 'pending');
    await participate(active, r[2]!, 'not_selected');
    await participate(active, r[3]!, 'removed');
    await participate(active, r[4]!, 'accepted');
    await participate(active, r[5]!, 'withdrawn');
    const response = await add(active, [r[0]!.userId, r[1]!.userId, r[2]!.userId, r[3]!.userId, r[4]!.userId, r[5]!.userId, r[0]!.userId]);
    expect(response.status).toBe(200);
    expect(AddParticipantsResponse.parse(await response.json())).toEqual({ added: 4, alreadyPresent: 2 });
    expect(await rowOf(active, r[0]!)).toEqual({ status: 'accepted', origin: 'coordinator', via_team_id: null });
    expect((await rowOf(active, r[1]!))!.status).toBe('accepted');
    expect((await rowOf(active, r[5]!))!.status).toBe('withdrawn');
    expect((await historyOf(active)).at(-1)).toEqual({ action: 'participation_added', detail: { count: 4 } });

    const planned = await add(m, [r[0]!.userId]);
    expect(AddParticipantsResponse.parse(await planned.json())).toEqual({ added: 1, alreadyPresent: 0 });
  });

  it('only active rescuers of the organization with a complete profile: otherwise VALIDATION_FAILED on that entry, and nothing changes', async () => {
    const m = await mission();
    for (const who of [incomplete, disabled, otherRescuer, coordinator]) {
      const error = await expectError(await add(m, [r[0]!.userId, who.userId]), 'VALIDATION_FAILED');
      expect(error.details).toMatchObject({ issues: [{ path: 'userIds.1' }] });
    }
    expect(await rowOf(m, r[0]!)).toBeUndefined();
  });

  it('only the coordinator; a closed mission is MISSION_CLOSED', async () => {
    const m = await mission();
    await expectError(await add(m, [r[0]!.userId], admin), 'FORBIDDEN');
    expect((await closeMission(m)).status).toBe(200);
    await expectError(await add(m, [r[0]!.userId]), 'MISSION_CLOSED');
  });
});

describe('addMissionTeams and removeMissionTeam (RF-802, D-V6, D-V7)', () => {
  const addTeams = (m: Mission, teamIds: string[], member: Member = coordinator) => call(member, 'POST', `/missions/${m.id}/teams`, { teamIds });
  let team: string;
  beforeAll(async () => {
    team = await fixtures.team(orgId, 'Whole team');
    for (const member of [r[0]!, r[1]!, r[2]!, r[3]!, incomplete, disabled]) await fixtures.addToTeam(team, member);
  });

  it('the members enter as Accepted through the team; Pending ones are accepted; the withdrawn and the not selected stay; the rest is left out', async () => {
    const m = await mission();
    await participate(m, r[1]!, 'pending');
    await participate(m, r[2]!, 'withdrawn');
    await participate(m, r[3]!, 'not_selected');
    const response = await addTeams(m, [team]);
    expect(response.status).toBe(200);
    expect(AddParticipantsResponse.parse(await response.json())).toEqual({ added: 2, alreadyPresent: 2 }); // incomplete and disabled: left out
    expect(await rowOf(m, r[0]!)).toEqual({ status: 'accepted', origin: 'team', via_team_id: team });
    expect(await rowOf(m, r[1]!)).toMatchObject({ status: 'accepted', origin: 'volunteer' });
    expect((await rowOf(m, r[2]!))!.status).toBe('withdrawn');
    expect((await rowOf(m, r[3]!))!.status).toBe('not_selected');
    expect(await rowOf(m, incomplete)).toBeUndefined();

    const detail = MissionDetail.parse(await (await call(coordinator, 'GET', `/missions/${m.id}`)).json());
    expect(detail.teams.map((t) => t.id)).toEqual([team]);
    // a second time: nothing new
    expect(AddParticipantsResponse.parse(await (await addTeams(m, [team])).json())).toEqual({ added: 0, alreadyPresent: 4 });
    expect((await historyOf(m)).at(-1)).toEqual({ action: 'team_added', detail: { teamIds: [team], added: 0 } });
  });

  it('removing the assignment keeps the members as they are; a team that is not assigned is NOT_FOUND', async () => {
    const m = await mission();
    await addTeams(m, [team]);
    const response = await call(coordinator, 'DELETE', `/missions/${m.id}/teams/${team}`);
    expect(response.status).toBe(204);
    expect((await rowOf(m, r[0]!))!.status).toBe('accepted');
    const detail = MissionDetail.parse(await (await call(coordinator, 'GET', `/missions/${m.id}`)).json());
    expect(detail.teams).toEqual([]);
    expect((await historyOf(m)).at(-1)).toEqual({ action: 'team_removed', detail: { teamId: team } });
    await expectError(await call(coordinator, 'DELETE', `/missions/${m.id}/teams/${team}`), 'NOT_FOUND');
  });

  it('an archived team or one of another organization is VALIDATION_FAILED; admin 403; closed mission MISSION_CLOSED', async () => {
    const m = await mission();
    for (const bad of [archivedTeam, otherTeam]) {
      const error = await expectError(await addTeams(m, [team, bad]), 'VALIDATION_FAILED');
      expect(error.details).toMatchObject({ issues: [{ path: 'teamIds.1' }] });
    }
    expect(await rowOf(m, r[0]!)).toBeUndefined();
    await expectError(await addTeams(m, [team], admin), 'FORBIDDEN');
    await addTeams(m, [team]);
    expect((await closeMission(m, [])).status).not.toBe(200); // the accepted ones must be in the attendance list
    const candidates = AttendanceCandidates.parse(await (await call(coordinator, 'GET', `/missions/${m.id}/attendance-candidates`)).json());
    expect(
      (
        await closeMission(
          m,
          candidates.items.map((c) => ({ participationId: c.participationId, participated: true })),
        )
      ).status,
    ).toBe(200);
    await expectError(await addTeams(m, [team]), 'MISSION_CLOSED');
    await expectError(await call(coordinator, 'DELETE', `/missions/${m.id}/teams/${team}`), 'MISSION_CLOSED');
  });
});

describe('a person who deleted their data (INV-22, D-P1)', () => {
  it('stays in the inbox, the closing dialog and the history of the mission as anonymized, without alias; and leaves the rescuer picker', async () => {
    const gone = await fixtures.member(orgId, 'rescuer', 'active', { ...withPassword, profile: 'complete', alias: 'volgoneresc' });
    const m = await mission();
    const offered = await call(gone, 'POST', `/my/missions/${m.id}/offer`, {});
    expect(offered.status).toBe(201);
    await fixtures.anonymize(gone);

    // The offer was still pending: it was withdrawn (D-P5), so it is not in the pending tab; it is kept, though (INV-22).
    expect((await inbox(coordinator, m)).items.map((i) => i.userId)).not.toContain(gone.userId);
    const [kept] = await fixtures.query<{ status: string }>(`SELECT status FROM participations WHERE mission_id = $1 AND user_id = $2`, [m.id, gone.userId]);
    expect(kept?.status).toBe('withdrawn');

    // An accepted one stays accepted, with the mark and no alias.
    const m2 = await mission();
    const other = await fixtures.member(orgId, 'rescuer', 'active', { ...withPassword, profile: 'complete', alias: 'volleftresc' });
    await participate(m2, other, 'accepted');
    await fixtures.anonymize(other);
    const row = (await inbox(coordinator, m2, '?status=accepted')).items.find((i) => i.userId === other.userId);
    expect(row).toMatchObject({ alias: '', anonymized: true, status: 'accepted' });
    const living = (await inbox(coordinator, m2, '?status=accepted')).items.filter((i) => i.userId !== other.userId);
    expect(living.every((i) => !i.anonymized)).toBe(true);

    const candidates = AttendanceCandidates.parse(await (await call(coordinator, 'GET', `/missions/${m2.id}/attendance-candidates`)).json());
    expect(candidates.items).toEqual([expect.objectContaining({ alias: '', anonymized: true })]);

    const history = MissionHistoryPage.parse(await (await call(coordinator, 'GET', `/missions/${m.id}/history`)).json());
    const offerRow = history.items.find((i) => i.action === 'participation_offered');
    expect(offerRow?.actor).toEqual({ id: gone.userId, alias: null, anonymized: true });
    expect(history.items.filter((i) => i.actor && i.actor.id === coordinator.userId).every((i) => i.actor!.anonymized === false)).toBe(true);

    const picker = await (await call(coordinator, 'GET', '/rescuers?pageSize=200')).json();
    expect(JSON.stringify(picker)).not.toContain(other.userId);
  });
});
