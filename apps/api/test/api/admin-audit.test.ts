// H6-privacidad on real PostGIS: what the administrator reads of a rescuer's personal data and of the register (RF-810, RF-813, RF-809,
// INV-19, INV-26, INV-01, D-P7, D-AL1). Fictitious data only (rule 10).
import { randomBytes } from 'node:crypto';
import { AuditLogPage, ERROR_HTTP, ErrorResponse, FileRef, MissionDetail, SensitiveRead, Skill, UserHistoryPage, type ErrorCode } from '@onway/contracts';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InMemoryFileStorage } from '../../src/files/file-storage.js';
import { mustLogin, startApp, withSession, type Session, type TestApp } from '../support/app.js';
import { Fixtures, TEST_PASSWORD, type Member } from '../support/fixtures.js';

let app: TestApp;
let fixtures: Fixtures;
const storage = new InMemoryFileStorage();
const sessions = new Map<string, Session>();
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('fictitious certificate')]);
const withPassword = { password: TEST_PASSWORD };

let orgId: string;
let admin: Member;
let coordinator: Member;
let otherAdmin: Member;

beforeAll(async () => {
  const { owner, app: appConnection } = inject('database');
  fixtures = new Fixtures(owner);
  app = await startApp({ database: appConnection, files: { storage } });
  orgId = await fixtures.organization('Org audit');
  admin = await fixtures.member(orgId, 'admin', 'active', withPassword);
  coordinator = await fixtures.member(orgId, 'coordinator', 'active', { ...withPassword, alias: 'auditcoord' });
  await fixtures.query(`UPDATE users SET display_name = 'Administración Ficticia' WHERE id = $1`, [admin.userId]);
  await fixtures.query(`UPDATE users SET display_name = 'Coordinación Ficticia' WHERE id = $1`, [coordinator.userId]);
  const otherOrg = await fixtures.organization('Org audit other');
  otherAdmin = await fixtures.member(otherOrg, 'admin', 'active', withPassword);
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

const dni = () => {
  const n = 10000000 + Math.floor(Math.random() * 89999999);
  return `${n}${'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23]}`;
};
const address = { street: 'Calle Inventada', number: '3', postalCode: '22700', locality: 'Jaca', province: 'Huesca', country: 'ES' };

/** A rescuer who fills their profile through the API, so the data are encrypted with the application's key. */
async function filledRescuer(name = 'Persona Ficticia') {
  const member = await fixtures.member(orgId, 'rescuer', 'active', withPassword);
  const document = dni();
  const response = await call(member, 'PATCH', '/my/profile', { fullName: name, phone: '600654321', document: { type: 'dni', number: document }, address });
  expect(response.status).toBe(200);
  await fixtures.query(`UPDATE users SET display_name = $2 WHERE id = $1`, [member.userId, name]);
  return { member, document };
}

const sensitiveRows = async (subject: string) =>
  fixtures.query<{ actor_user_id: string }>(`SELECT actor_user_id FROM audit_log WHERE action = 'sensitive_data_read' AND subject_user_id = $1`, [subject]);

const auditLog = async (query = '') => {
  const response = await call(admin, 'GET', `/admin/audit-log${query}`);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return AuditLogPage.parse(await response.json());
};

describe('readUserSensitive (RF-810, INV-19)', () => {
  it('gives document and address complete, never cached, and every read leaves its row in the register', async () => {
    const { member, document } = await filledRescuer('Lectura Ficticia');
    for (let i = 1; i <= 2; i++) {
      const response = await call(admin, 'POST', `/admin/users/${member.userId}/sensitive`);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(SensitiveRead.parse(await response.json())).toEqual({ userId: member.userId, document: { type: 'dni', number: document }, address });
      expect(await sensitiveRows(member.userId)).toHaveLength(i);
    }
    const log = await auditLog(`?onlyAccessToPersonalData=true&userId=${member.userId}`);
    expect(log.total).toBe(2);
    expect(log.items[0]).toMatchObject({
      action: 'sensitive_data_read',
      actor: { id: admin.userId, displayName: 'Administración Ficticia' },
      subject: { id: member.userId, displayName: 'Lectura Ficticia' },
    });
  });

  it('a profile not filled in yet gives nulls, and the read is recorded all the same', async () => {
    const empty = await fixtures.member(orgId, 'rescuer', 'active', withPassword);
    const response = await call(admin, 'POST', `/admin/users/${empty.userId}/sensitive`);
    expect(SensitiveRead.parse(await response.json())).toEqual({ userId: empty.userId, document: null, address: null });
    expect(await sensitiveRows(empty.userId)).toHaveLength(1);
  });

  it('a person of another organization, a coordinator, someone who deleted their data or nobody: NOT_FOUND and no row (INV-01)', async () => {
    const { member } = await filledRescuer();
    await expectError(await call(otherAdmin, 'POST', `/admin/users/${member.userId}/sensitive`), 'NOT_FOUND');
    await expectError(await call(admin, 'POST', `/admin/users/${coordinator.userId}/sensitive`), 'NOT_FOUND');
    await expectError(await call(admin, 'POST', '/admin/users/00000000-0000-4000-8000-000000000000/sensitive'), 'NOT_FOUND');
    expect(await sensitiveRows(member.userId)).toHaveLength(0);
    const { member: gone } = await filledRescuer();
    await fixtures.anonymize(gone);
    await expectError(await call(admin, 'POST', `/admin/users/${gone.userId}/sensitive`), 'NOT_FOUND');
    expect(await sensitiveRows(gone.userId)).toHaveLength(0);
  });

  it('only the administrator: the coordinator and the rescuer get 403 (rule 2, D-24)', async () => {
    const { member } = await filledRescuer();
    await expectError(await call(coordinator, 'POST', `/admin/users/${member.userId}/sensitive`), 'FORBIDDEN');
    await expectError(await call(member, 'POST', `/admin/users/${member.userId}/sensitive`), 'FORBIDDEN');
    expect(await sensitiveRows(member.userId)).toHaveLength(0);
  });
});

describe('listUserHistory (RF-809, INV-21)', () => {
  it("is the same as the rescuer's own history; a person of another organization is NOT_FOUND; the coordinator gets 403", async () => {
    const { member } = await filledRescuer();
    const created = await call(coordinator, 'POST', '/missions', { name: `Audit ${randomBytes(4).toString('hex')}`, target: { source: 'map', lat: 42.6, lon: 0.65 } });
    const m = MissionDetail.parse(await created.json());
    await call(coordinator, 'POST', `/missions/${m.id}/activate`, { confirmWithoutValidatedRoute: true });
    const p = await fixtures.participation(m.id, member, 'accepted', coordinator.userId);
    expect((await call(coordinator, 'POST', `/missions/${m.id}/close`, { attendance: [{ participationId: p, participated: true }] })).status).toBe(200);

    const response = await call(admin, 'GET', `/admin/users/${member.userId}/history`);
    expect(response.status).toBe(200);
    const page = UserHistoryPage.parse(await response.json());
    const own = UserHistoryPage.parse(await (await call(member, 'GET', '/my/history')).json());
    expect(page).toEqual(own);
    expect(page.items.map((i) => i.missionId)).toEqual([m.id]);

    await expectError(await call(otherAdmin, 'GET', `/admin/users/${member.userId}/history`), 'NOT_FOUND');
    await expectError(await call(coordinator, 'GET', `/admin/users/${member.userId}/history`), 'FORBIDDEN');
  });
});

describe('listAuditLog (RF-813, INV-26, D-P7, D-AL1)', () => {
  it('shows accesses and account changes with names, filters them, and never the history of missions, routes or teams', async () => {
    const { member } = await filledRescuer('Certificado Ficticio');
    // a course with a certificate, opened by the administrator (INV-26)
    const session = await mustLogin(app, member.email, TEST_PASSWORD);
    const form = new FormData();
    form.set('purpose', 'certificate');
    form.set('file', new Blob([new Uint8Array(PDF)]), 'x.pdf');
    const file = FileRef.parse(await (await fetch(`${app.baseUrl}/files`, { method: 'POST', headers: withSession(session), body: form })).json());
    const skill = Skill.parse(
      await (
        await fetch(`${app.baseUrl}/my/skills`, {
          method: 'POST',
          headers: { ...withSession(session), 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Curso ficticio', kind: 'course', certificateFileId: file.id }),
        })
      ).json(),
    );
    expect((await call(admin, 'POST', `/skills/${skill.id}/certificate-link`)).status).toBe(200);
    // a change of account and two rows that the register does not show (a team, a mission)
    expect((await call(admin, 'PATCH', `/admin/users/${member.userId}`, { accountStatus: 'disabled' })).status).toBe(200);
    await fixtures.query(`INSERT INTO audit_log (organization_id, entity_type, action, actor_user_id) VALUES ($1, 'team', 'team_created', $2), ($1, 'mission', 'mission_closed', $2)`, [
      orgId,
      coordinator.userId,
    ]);

    const mine = await auditLog(`?userId=${member.userId}`);
    expect(mine.items.map((i) => i.action)).toEqual(['account_disabled', 'certificate_opened']); // `profile_completed` is not in the register (D-P7)
    expect(mine.items[1]).toMatchObject({ actor: { displayName: 'Administración Ficticia' }, subject: { displayName: 'Certificado Ficticio' } });

    const all = await auditLog('?pageSize=200');
    expect(all.items.some((i) => (i.action as string) === 'team_created' || (i.action as string) === 'mission_closed')).toBe(false);
    expect(all.items.map((i) => i.id)).toEqual([...all.items.map((i) => i.id)].sort((a, b) => b - a)); // newest first

    expect((await auditLog(`?userId=${member.userId}&action=certificate_opened`)).items.map((i) => i.action)).toEqual(['certificate_opened']);
    expect((await auditLog(`?userId=${member.userId}&onlyAccessToPersonalData=true`)).items.map((i) => i.action)).toEqual(['certificate_opened']);
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect((await auditLog(`?from=${encodeURIComponent(future)}`)).total).toBe(0);
    expect((await auditLog(`?to=${encodeURIComponent('2000-01-01T00:00:00Z')}`)).total).toBe(0);
    const paged = await auditLog(`?userId=${member.userId}&pageSize=1&page=2`);
    expect(paged).toMatchObject({ total: 2, items: [{ action: 'certificate_opened' }] });
  });

  it('another organization sees none of these rows (INV-01); the coordinator and the rescuer get 403', async () => {
    const response = await call(otherAdmin, 'GET', '/admin/audit-log?pageSize=200');
    const page = AuditLogPage.parse(await response.json());
    expect(JSON.stringify(page)).not.toContain(admin.userId);
    await expectError(await call(coordinator, 'GET', '/admin/audit-log'), 'FORBIDDEN');
    const { member } = await filledRescuer();
    await expectError(await call(member, 'GET', '/admin/audit-log'), 'FORBIDDEN');
  });
});
