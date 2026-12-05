import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { ERROR_HTTP, ErrorResponse, MissionDetail, MyMissionDetail, MyParticipation, type ErrorCode } from '@onway/contracts';
import type { z } from 'zod';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { mustLogin, startApp, withSession, type Session, type TestApp } from '../support/app.js';
import { Fixtures, TEST_PASSWORD, type Member } from '../support/fixtures.js';

// H6-voluntariado T3 on real PostGIS: the rescuer offers themselves and withdraws (RF-605, INV-09, INV-12, INV-20, RN-15, S-01).
type Mission = z.infer<typeof MissionDetail>;

let app: TestApp;
let fixtures: Fixtures;
const sessions = new Map<string, Session>();

let orgId: string;
let coordinator: Member;
let admin: Member;
let rescuer: Member;
let second: Member;
let incomplete: Member;
let stranger: Member; // a rescuer of another organization

const complete = { password: TEST_PASSWORD, profile: 'complete', alias: true } as const;

beforeAll(async () => {
  const { owner, app: appConnection } = inject('database');
  fixtures = new Fixtures(owner);
  app = await startApp({ database: appConnection });
  orgId = await fixtures.organization('Org offer');
  coordinator = await fixtures.member(orgId, 'coordinator', 'active', { password: TEST_PASSWORD });
  admin = await fixtures.member(orgId, 'admin', 'active', { password: TEST_PASSWORD });
  rescuer = await fixtures.member(orgId, 'rescuer', 'active', complete);
  second = await fixtures.member(orgId, 'rescuer', 'active', complete);
  incomplete = await fixtures.member(orgId, 'rescuer', 'active', { password: TEST_PASSWORD });
  const otherOrg = await fixtures.organization('Org offer other');
  stranger = await fixtures.member(otherOrg, 'rescuer', 'active', complete);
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

async function mission(state: 'planning' | 'active' | 'closed'): Promise<Mission> {
  const created = await call(coordinator, 'POST', '/missions', { name: `Offer ${randomBytes(4).toString('hex')}`, target: { source: 'map', lat: 42.6, lon: 0.65 } });
  expect(created.status).toBe(201);
  let current = MissionDetail.parse(await created.json());
  if (state === 'planning') return current;
  const activated = await call(coordinator, 'POST', `/missions/${current.id}/activate`, { confirmWithoutValidatedRoute: true });
  current = MissionDetail.parse(await activated.json());
  if (state === 'active') return current;
  const closed = await call(coordinator, 'POST', `/missions/${current.id}/close`, { attendance: [] });
  return MissionDetail.parse(await closed.json());
}

const offer = (member: Member, missionId: string) => call(member, 'POST', `/my/missions/${missionId}/offer`);
const withdraw = (member: Member, missionId: string) => call(member, 'DELETE', `/my/missions/${missionId}/offer`);
const rowOf = async (missionId: string, member: Member) =>
  (await fixtures.query<{ status: string; origin: string }>(`SELECT status::text, origin::text FROM participations WHERE mission_id = $1 AND user_id = $2`, [missionId, member.userId]))[0];
const auditOf = (missionId: string) =>
  fixtures.query<{ action: string; actor_user_id: string; detail: Record<string, unknown> }>(
    `SELECT action, actor_user_id, detail FROM audit_log WHERE entity_type = 'mission' AND entity_id = $1 AND action LIKE 'participation_%' ORDER BY id`,
    [missionId],
  );

describe('offerToMission (RF-605)', () => {
  it('creates the rescuer’s own Pendiente offer (201), visible in getMyMission, with a line in the history of the mission', async () => {
    const active = await mission('active');
    const response = await offer(rescuer, active.id);
    expect(response.status).toBe(201);
    const mine = MyParticipation.parse(await response.json());
    expect(mine).toMatchObject({ status: 'pending', decidedAt: null });
    expect(mine.offeredAt).not.toBeNull();
    expect(await rowOf(active.id, rescuer)).toEqual({ status: 'pending', origin: 'volunteer' });

    const detail = MyMissionDetail.parse(await (await call(rescuer, 'GET', `/my/missions/${active.id}`)).json());
    expect(detail).toMatchObject({ myParticipation: { status: 'pending' }, canOffer: false, canWithdraw: true, offerBlockedReason: 'already_offered' });
    expect(await auditOf(active.id)).toEqual([{ action: 'participation_offered', actor_user_id: rescuer.userId, detail: {} }]);
  });

  it('a second offer is ALREADY_OFFERED (INV-12), also after an answer of the coordinator', async () => {
    const active = await mission('active');
    expect((await offer(rescuer, active.id)).status).toBe(201);
    await expectError(await offer(rescuer, active.id), 'ALREADY_OFFERED');
    for (const status of ['accepted', 'not_selected', 'removed'] as const) {
      const other = await mission('active');
      await fixtures.participation(other.id, rescuer, status, coordinator.userId);
      await expectError(await offer(rescuer, other.id), 'ALREADY_OFFERED');
      expect((await rowOf(other.id, rescuer))!.status).toBe(status);
    }
  });

  it('after withdrawing, the rescuer may offer again (S-01)', async () => {
    const active = await mission('active');
    expect((await offer(second, active.id)).status).toBe(201);
    expect((await withdraw(second, active.id)).status).toBe(200);
    const again = await offer(second, active.id);
    expect(again.status).toBe(201);
    expect(MyParticipation.parse(await again.json()).status).toBe('pending');
    expect((await auditOf(active.id)).map((r) => r.action)).toEqual(['participation_offered', 'participation_withdrawn', 'participation_offered']);
  });

  it('with an incomplete profile, PROFILE_INCOMPLETE says what is missing, and nothing is written (INV-20)', async () => {
    const active = await mission('active');
    const error = await expectError(await offer(incomplete, active.id), 'PROFILE_INCOMPLETE');
    expect(error.details).toEqual({ missing: ['phone', 'document', 'address'] });
    expect(await rowOf(active.id, incomplete)).toBeUndefined();
  });

  it('a closed mission is MISSION_NOT_ACTIVE; one in planning or of another organization is NOT_FOUND (INV-08, INV-01)', async () => {
    await expectError(await offer(rescuer, (await mission('closed')).id), 'MISSION_NOT_ACTIVE');
    const planning = await mission('planning');
    await expectError(await offer(rescuer, planning.id), 'NOT_FOUND');
    await expectError(await offer(stranger, (await mission('active')).id), 'NOT_FOUND');
    await expectError(await offer(rescuer, '00000000-0000-4000-8000-000000000000'), 'NOT_FOUND');
    expect(await rowOf(planning.id, rescuer)).toBeUndefined();
  });

  it('the staff cannot offer (403): it is the rescuer’s own write only (RN-02)', async () => {
    const active = await mission('active');
    await expectError(await offer(coordinator, active.id), 'FORBIDDEN');
    await expectError(await offer(admin, active.id), 'FORBIDDEN');
  });
});

describe('withdrawOffer (RF-605)', () => {
  it('withdraws a Pendiente offer (200) and the rescuer sees it as withdrawn', async () => {
    const active = await mission('active');
    await offer(rescuer, active.id);
    const response = await withdraw(rescuer, active.id);
    expect(response.status).toBe(200);
    expect(MyParticipation.parse(await response.json()).status).toBe('withdrawn');
    const detail = MyMissionDetail.parse(await (await call(rescuer, 'GET', `/my/missions/${active.id}`)).json());
    expect(detail).toMatchObject({ myParticipation: { status: 'withdrawn' }, canOffer: true, canWithdraw: false });
  });

  it('an accepted or rejected offer is the coordinator’s: INVALID_STATE_TRANSITION, nothing changes', async () => {
    for (const status of ['accepted', 'not_selected'] as const) {
      const active = await mission('active');
      await fixtures.participation(active.id, rescuer, status, coordinator.userId);
      await expectError(await withdraw(rescuer, active.id), 'INVALID_STATE_TRANSITION');
      expect((await rowOf(active.id, rescuer))!.status).toBe(status);
    }
  });

  it('without an offer it is NOT_FOUND; in a closed mission, MISSION_NOT_ACTIVE', async () => {
    await expectError(await withdraw(rescuer, (await mission('active')).id), 'NOT_FOUND');
    const active = await mission('active');
    await offer(rescuer, active.id);
    await call(coordinator, 'POST', `/missions/${active.id}/close`, { attendance: [] });
    await expectError(await withdraw(rescuer, active.id), 'MISSION_NOT_ACTIVE');
    expect((await rowOf(active.id, rescuer))!.status).toBe('pending');
  });

  it('when the coordinator accepts while the rescuer withdraws, nothing is withdrawn and the history says nothing (race)', async () => {
    const active = await mission('active');
    await offer(rescuer, active.id);
    // Another transaction holds the row; the withdrawal reads «pending», waits on its UPDATE and, once the row is accepted, changes nothing.
    const holder = new pg.Client(inject('database').owner);
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`SELECT id FROM participations WHERE mission_id = $1 AND user_id = $2 FOR UPDATE`, [active.id, rescuer.userId]);
      const pending = withdraw(rescuer, active.id);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await holder.query(`UPDATE participations SET status = 'accepted', decided_by = $3, decided_at = now() WHERE mission_id = $1 AND user_id = $2`, [
        active.id,
        rescuer.userId,
        coordinator.userId,
      ]);
      await holder.query('COMMIT');
      await expectError(await pending, 'INVALID_STATE_TRANSITION');
    } finally {
      await holder.end();
    }
    expect((await rowOf(active.id, rescuer))!.status).toBe('accepted');
    expect((await auditOf(active.id)).map((r) => r.action)).toEqual(['participation_offered']);
  });

  it('the staff gets 403', async () => {
    await expectError(await withdraw(coordinator, (await mission('active')).id), 'FORBIDDEN');
  });
});
