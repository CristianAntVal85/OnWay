// H6-privacidad on real PostGIS: the rescuer's own history (RF-809, INV-21), who accessed their data (INV-19, INV-26, INV-28, D-P2)
// and, from T5, the download and the deletion of their data (RF-812, INV-22, D-P3, D-P6). Fictitious data only (rule 10).
import { randomBytes } from 'node:crypto';
import { DataExport, ERROR_HTTP, ErrorResponse, FileRef, MissionDetail, MissionHistoryPage, MyAccessLogItem, MyHistoryItem, ParticipationsPage, Skill, type ErrorCode } from '@onway/contracts';
import { z } from 'zod';
import { Logger } from '@nestjs/common';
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

/** A valid fictitious DNI, different each time (INV-24 compares documents within the organization). */
const dni = () => {
  const n = 10000000 + Math.floor(Math.random() * 89999999);
  return `${n}${'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23]}`;
};
const address = { street: 'Calle Inventada', number: '7', postalCode: '22600', locality: 'Sabiñánigo', province: 'Huesca', country: 'ES' };

/** A rescuer who fills their profile through the API, so document and address are encrypted with the application's key. */
async function filledRescuer() {
  const member = await fixtures.member(orgId, 'rescuer', 'active', withPassword);
  const document = dni();
  const response = await call(member, 'PATCH', '/my/profile', { fullName: 'Persona Ficticia Borrable', phone: '600123456', document: { type: 'dni', number: document }, address });
  expect(response.status).toBe(200);
  return { member, document };
}

/** A course with a certificate, through the API. */
async function certificateOf(member: Member) {
  const session = await mustLogin(app, member.email, TEST_PASSWORD);
  const form = new FormData();
  form.set('purpose', 'certificate');
  form.set('file', new Blob([new Uint8Array(PDF)]), 'x.pdf');
  const file = FileRef.parse(await (await fetch(`${app.baseUrl}/files`, { method: 'POST', headers: withSession(session), body: form })).json());
  const response = await fetch(`${app.baseUrl}/my/skills`, {
    method: 'POST',
    headers: { ...withSession(session), 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Curso ficticio', kind: 'course', certificateFileId: file.id }),
  });
  return { file, skill: Skill.parse(await response.json()) };
}

describe('exportMyData (RF-812, D-P3)', () => {
  it('downloads everything kept about me, with document and address complete, as a JSON attachment never stored by a cache', async () => {
    const { member, document } = await filledRescuer();
    await certificateOf(member);
    const m = await mission();
    const p = await fixtures.participation(m.id, member, 'accepted', coordinator.userId);
    await close(m, { [p]: true });

    const response = await call(member, 'GET', '/my/data-export');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^application\/json/);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="onway-mis-datos.json"');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = DataExport.parse(JSON.parse(await response.text()));
    expect(data.account).toMatchObject({ email: member.email, role: 'rescuer' });
    expect(data.profile).toMatchObject({ status: 'complete', fullName: 'Persona Ficticia Borrable', phone: '600123456', document: { type: 'dni', number: document }, address });
    expect(data.account.alias).not.toBeNull();
    expect(data.skills).toEqual([expect.objectContaining({ name: 'Curso ficticio', hasCertificate: true })]);
    expect(data.participations).toEqual([expect.objectContaining({ missionId: m.id, status: 'accepted', participated: true })]);
    expect(data.history.map((h) => h.missionId)).toEqual([m.id]);
    expect(JSON.stringify(data)).not.toMatch(/password|storage|\$argon2/i);
  });

  it('the logs of the API never contain the document or the address it exported', async () => {
    const { member, document } = await filledRescuer();
    const logged: string[] = [];
    const collect = (...args: unknown[]) => void logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    Logger.overrideLogger({ log: collect, warn: collect, error: collect, debug: collect, verbose: collect, fatal: collect });
    try {
      const response = await call(member, 'GET', '/my/data-export');
      expect(response.status).toBe(200);
      expect(await response.text()).toContain(document);
      const text = logged.join('\n');
      expect(text).toMatch(/GET \/api\/v1\/my\/data-export 200/); // the capture works
      for (const needle of [document, address.street, 'Persona Ficticia Borrable', '600123456']) expect(text, needle).not.toContain(needle);
    } finally {
      Logger.overrideLogger(false);
    }
  });

  it("is only the rescuer's: the staff get 403", async () => {
    await expectError(await call(coordinator, 'GET', '/my/data-export'), 'FORBIDDEN');
    await expectError(await call(admin, 'GET', '/my/data-export'), 'FORBIDDEN');
  });
});

describe('deleteMyData (RF-812, INV-22, D-P1, D-P5, D-P6)', () => {
  it('with a wrong password nothing changes', async () => {
    const { member } = await filledRescuer();
    await expectError(await call(member, 'DELETE', '/my/profile', { password: 'not-the-password', confirm: 'ELIMINAR' }), 'INVALID_CREDENTIALS');
    expect((await call(member, 'GET', '/my/profile')).status).toBe(200);
    const [row] = await fixtures.query<{ anonymized_at: Date | null }>(`SELECT anonymized_at FROM users WHERE id = $1`, [member.userId]);
    expect(row!.anonymized_at).toBeNull();
    await expectError(await call(member, 'DELETE', '/my/profile', { password: TEST_PASSWORD, confirm: 'eliminar' }), 'VALIDATION_FAILED');
  });

  it('erases my data, closes my session and the certificate file; participations stay with the person anonymized', async () => {
    const { member } = await filledRescuer();
    const { file } = await certificateOf(member);
    const [stored] = await fixtures.query<{ storage_key: string }>(`SELECT storage_key FROM files WHERE id = $1`, [file.id]);
    expect(await storage.get(stored!.storage_key)).toBeTruthy();
    const closed = await mission();
    const p = await fixtures.participation(closed.id, member, 'accepted', coordinator.userId);
    await close(closed, { [p]: true });
    const open = await mission();
    expect((await call(member, 'POST', `/my/missions/${open.id}/offer`, {})).status).toBe(201);

    const response = await call(member, 'DELETE', '/my/profile', { password: TEST_PASSWORD, confirm: 'ELIMINAR' });
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toMatch(/^onway_session=;.*Max-Age=0/);

    // the session is gone, and so is the account: the same cookie is refused and the password no longer opens it
    await expectError(await call(member, 'GET', '/my/profile'), 'UNAUTHENTICATED');
    const login = await fetch(`${app.baseUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: member.email, password: TEST_PASSWORD }) });
    expect(login.ok).toBe(false);

    // D-P6: the file left the storage once the deletion was committed
    await expect(storage.get(stored!.storage_key)).rejects.toThrow();

    // INV-22: the participations stay, the confirmed attendance too; the open offer was withdrawn (D-P5)
    const parts = await fixtures.query<{ mission_id: string; status: string; participated: boolean | null }>(
      `SELECT mission_id, status, participated FROM participations WHERE user_id = $1 ORDER BY status`,
      [member.userId],
    );
    expect(parts).toEqual([
      { mission_id: closed.id, status: 'accepted', participated: true },
      { mission_id: open.id, status: 'withdrawn', participated: null },
    ]);
    // the staff see the person as anonymized, without alias (D-P1)
    const inbox = ParticipationsPage.parse(await (await call(coordinator, 'GET', `/missions/${closed.id}/participations?status=accepted`)).json());
    expect(inbox.items).toEqual([expect.objectContaining({ userId: member.userId, alias: '', anonymized: true })]);
    const history = MissionHistoryPage.parse(await (await call(coordinator, 'GET', `/missions/${open.id}/history`)).json());
    expect(history.items.find((i) => i.action === 'participation_offered')?.actor).toEqual({ id: member.userId, alias: null, anonymized: true });
    // the administrator no longer finds the person, and the deletion is recorded without data
    await expectError(await call(admin, 'GET', `/admin/users/${member.userId}`), 'NOT_FOUND');
    const [audit] = await fixtures.query<{ detail: unknown }>(`SELECT detail FROM audit_log WHERE action = 'personal_data_deleted' AND subject_user_id = $1`, [member.userId]);
    expect(audit).toEqual({ detail: {} });
  });

  it("is only the rescuer's: the staff get 403", async () => {
    await expectError(await call(coordinator, 'DELETE', '/my/profile', { password: TEST_PASSWORD, confirm: 'ELIMINAR' }), 'FORBIDDEN');
  });
});
