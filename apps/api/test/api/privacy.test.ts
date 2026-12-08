// H6-privacidad on real PostGIS: the rescuer's own history (RF-809, INV-21), who accessed their data (INV-19, INV-26, INV-28, D-P2)
// and, from T5, the download and the deletion of their data (RF-812, INV-22, D-P3, D-P6). Fictitious data only (rule 10).
import { randomBytes } from 'node:crypto';
import { ERROR_HTTP, ErrorResponse, FileRef, MissionDetail, MyAccessLogItem, MyHistoryItem, Skill, type ErrorCode } from '@onway/contracts';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InMemoryFileStorage } from '../../src/files/file-storage.js';
import { mustLogin, startApp, withSession, type Session, type TestApp } from '../support/app.js';
import { Fixtures, TEST_PASSWORD, type Member } from '../support/fixtures.js';

type Mission = z.infer<typeof MissionDetail>;
const HistoryPage = z.strictObject({ items: z.array(MyHistoryItem), page: z.number(), pageSize: z.number(), total: z.number() });
const AccessLogPage = z.strictObject({ items: z.array(MyAccessLogItem), page: z.number(), pageSize: z.number(), total: z.number() });

let app: TestApp;
let fixtures: Fixtures;
const storage = new InMemoryFileStorage();
const sessions = new Map<string, Session>();
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('fictitious certificate')]);

let orgId: string;
let coordinator: Member;
let admin: Member;
let otherCoordinator: Member;
const withPassword = { password: TEST_PASSWORD };

beforeAll(async () => {
  const { owner, app: appConnection } = inject('database');
  fixtures = new Fixtures(owner);
  app = await startApp({ database: appConnection, files: { storage } });
  orgId = await fixtures.organization('Org privacy');
  coordinator = await fixtures.member(orgId, 'coordinator', 'active', { ...withPassword, alias: 'privcoord' });
  admin = await fixtures.member(orgId, 'admin', 'active', { ...withPassword, alias: 'privadmin' });
  otherCoordinator = await fixtures.member(orgId, 'coordinator', 'active', { ...withPassword, alias: 'privother' });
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
}

const rescuer = (alias = `priv${randomBytes(3).toString('hex').replace(/[0-9]/g, 'x')}`) => fixtures.member(orgId, 'rescuer', 'active', { ...withPassword, profile: 'complete', alias });

async function mission(): Promise<Mission> {
  const created = await call(coordinator, 'POST', '/missions', { name: `Privacy ${randomBytes(4).toString('hex')}`, target: { source: 'map', lat: 42.6, lon: 0.65 } });
  expect(created.status).toBe(201);
  const current = MissionDetail.parse(await created.json());
  return MissionDetail.parse(await (await call(coordinator, 'POST', `/missions/${current.id}/activate`, { confirmWithoutValidatedRoute: true })).json());
}

/** Closes the mission marking each accepted participation as given (RF-208). */
async function close(m: Mission, attendance: Record<string, boolean>) {
  const response = await call(coordinator, 'POST', `/missions/${m.id}/close`, {
    attendance: Object.entries(attendance).map(([participationId, participated]) => ({ participationId, participated })),
  });
  expect(response.status).toBe(200);
}

const myHistory = async (member: Member, query = '') => {
  const response = await call(member, 'GET', `/my/history${query}`);
  expect(response.status).toBe(200);
  return HistoryPage.parse(await response.json());
};

const myAccessLog = async (member: Member, query = '') => {
  const response = await call(member, 'GET', `/my/access-log${query}`);
  expect(response.status).toBe(200);
  return AccessLogPage.parse(await response.json());
};

describe('listMyHistory (RF-809, INV-21)', () => {
  it('only the closed missions where the participation was confirmed, newest first, with dates and the team', async () => {
    const me = await rescuer();
    const mate = await rescuer();
    const team = await fixtures.team(orgId, `Privacy team ${randomBytes(2).toString('hex')}`);
    await fixtures.query(`UPDATE teams SET locality = 'Jaca' WHERE id = $1`, [team]);

    const first = await mission();
    const p1 = await fixtures.participation(first.id, me, 'accepted', coordinator.userId, { viaTeamId: team });
    const q1 = await fixtures.participation(first.id, mate, 'accepted', coordinator.userId);
    await close(first, { [p1]: true, [q1]: false });

    const second = await mission();
    const p2 = await fixtures.participation(second.id, me, 'accepted', coordinator.userId);
    await close(second, { [p2]: true });

    const unconfirmed = await mission(); // accepted, but unmarked at closing (D-27)
    const p3 = await fixtures.participation(unconfirmed.id, me, 'accepted', coordinator.userId);
    await close(unconfirmed, { [p3]: false });

    const stillActive = await mission();
    await fixtures.participation(stillActive.id, me, 'accepted', coordinator.userId);

    const page = await myHistory(me);
    expect(page.total).toBe(2);
    expect(page.items.map((i) => i.missionId)).toEqual([second.id, first.id]);
    expect(page.items[1]).toMatchObject({ missionName: first.name, team: { id: team, locality: 'Jaca' } });
    expect(page.items[1]!.activatedAt).not.toBeNull();
    expect(page.items[0]!.team).toBeNull();

    // the unmarked mate has nothing
    expect((await myHistory(mate)).total).toBe(0);

    // a reopened mission leaves the history until it is closed again and confirmed
    expect((await call(coordinator, 'POST', `/missions/${second.id}/reopen`)).status).toBe(200);
    expect((await myHistory(me)).items.map((i) => i.missionId)).toEqual([first.id]);
    await close(second, { [p2]: true });
    expect((await myHistory(me)).total).toBe(2);

    // pages
    const paged = await myHistory(me, '?pageSize=1&page=2');
    expect(paged).toMatchObject({ page: 2, pageSize: 1, total: 2 });
    expect(paged.items.map((i) => i.missionId)).toEqual([first.id]);
    expect(await myHistory(me, '?pageSize=1&page=9')).toMatchObject({ items: [], total: 2 });
  });

  it("is only the rescuer's: the staff get 403 (the coordinator never sees a history, D-24)", async () => {
    await expectError(await call(coordinator, 'GET', '/my/history'), 'FORBIDDEN');
    await expectError(await call(admin, 'GET', '/my/history'), 'FORBIDDEN');
  });
});

describe('listMyAccessLog (INV-19, INV-26, INV-28, D-P2)', () => {
  it("shows who read my sensitive data and who opened my certificates, by alias and role; never someone else's rows", async () => {
    const me = await rescuer();
    const someoneElse = await rescuer();

    // a course with a certificate, through the API
    const session = await mustLogin(app, me.email, TEST_PASSWORD);
    const form = new FormData();
    form.set('purpose', 'certificate');
    form.set('file', new Blob([new Uint8Array(PDF)]), 'x.pdf');
    const file = FileRef.parse(await (await fetch(`${app.baseUrl}/files`, { method: 'POST', headers: withSession(session), body: form })).json());
    const skillResponse = await fetch(`${app.baseUrl}/my/skills`, {
      method: 'POST',
      headers: { ...withSession(session), 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Fictitious course', kind: 'course', certificateFileId: file.id }),
    });
    const skill = Skill.parse(await skillResponse.json());

    // INV-28: a coordinator with no participation of mine cannot open it, and leaves no row
    expect((await call(otherCoordinator, 'POST', `/skills/${skill.id}/certificate-link`)).status).toBe(404);
    expect((await myAccessLog(me)).total).toBe(0);

    // with a pending participation in a mission of the organization, they can, and it is recorded (INV-26)
    const m = await mission();
    await fixtures.participation(m.id, me, 'pending', coordinator.userId);
    expect((await call(otherCoordinator, 'POST', `/skills/${skill.id}/certificate-link`)).status).toBe(200);
    // my own opening leaves nothing
    expect((await call(me, 'POST', `/skills/${skill.id}/certificate-link`)).status).toBe(200);

    // INV-19: the administrator's read of my sensitive data (the audited function, as `readUserSensitive` will call it)
    await fixtures.query(
      `INSERT INTO audit_log (organization_id, entity_type, entity_id, action, actor_user_id, subject_user_id, occurred_at) VALUES ($1, 'rescuer_sensitive', NULL, 'sensitive_data_read', $2, $3, now() + interval '1 second')`,
      [orgId, admin.userId, me.userId],
    );
    // somebody else's and other actions do not show
    await fixtures.query(`INSERT INTO audit_log (organization_id, entity_type, action, actor_user_id, subject_user_id) VALUES ($1, 'x', 'sensitive_data_read', $2, $3)`, [
      orgId,
      admin.userId,
      someoneElse.userId,
    ]);
    await fixtures.query(`INSERT INTO audit_log (organization_id, entity_type, action, actor_user_id, subject_user_id) VALUES ($1, 'x', 'role_changed', $2, $3)`, [orgId, admin.userId, me.userId]);

    const response = await call(me, 'GET', '/my/access-log');
    const text = await response.clone().text();
    const log = AccessLogPage.parse(await response.json());
    expect(log.total).toBe(2);
    expect(log.items.map((i) => [i.action, i.actor?.alias, i.actorRole])).toEqual([
      ['sensitive_data_read', 'privadmin', 'admin'],
      ['certificate_opened', 'privother', 'coordinator'],
    ]);
    expect(log.items[1]!.actor).toEqual({ id: otherCoordinator.userId, alias: 'privother', anonymized: false });
    // D-P2: never the name or the e-mail of whoever accessed
    expect(text).not.toMatch(/Fictitious|@example\.org/);

    expect(await myAccessLog(me, '?pageSize=1&page=2')).toMatchObject({ total: 2, items: [{ action: 'certificate_opened' }] });
    expect((await myAccessLog(someoneElse)).total).toBe(1);
  });

  it("is only the rescuer's: the staff get 403", async () => {
    await expectError(await call(coordinator, 'GET', '/my/access-log'), 'FORBIDDEN');
    await expectError(await call(admin, 'GET', '/my/access-log'), 'FORBIDDEN');
  });
});
