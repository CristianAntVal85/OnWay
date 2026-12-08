import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { startDatabase, type TestDatabase } from './fixture.js';

// H6-privacidad on the real `onway_app` login: INV-19 (the administrator reads sensitive data only through `read_rescuer_sensitive`,
// which audits in the same transaction), INV-22 (`delete_own_rescuer_data`, redefined in 0016: alias and open offers, D-P1, D-P5)
// and `list_my_access_log` (D-P8, 0016).
let db: TestDatabase;
let owner: pg.Pool;
let app: pg.Pool;

const orgId = randomUUID();
const otherOrgId = randomUUID();
const ids = {
  admin: randomUUID(),
  coordinator: randomUUID(),
  rescuer: randomUUID(),
  other: randomUUID(),
  stranger: randomUUID(),
  profile: randomUUID(),
  otherProfile: randomUUID(),
  active: randomUUID(),
  closed: randomUUID(),
  file: randomUUID(),
};

type Role = 'admin' | 'coordinator' | 'rescuer';
const ctx = (userId: string, role: Role, org = orgId) => ({ orgId: org, userId, role });

/** Runs `fn` in a transaction of `onway_app` with the context of the real API (doc 05 §6.1); always rolled back. */
async function asApp<T>(context: { orgId: string; userId: string; role: Role }, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await app.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true), set_config('app.role', $3, true)`, [context.orgId, context.userId, context.role]);
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const auditRows = async (client: pg.PoolClient | pg.Pool, action: string) =>
  (await client.query<{ actor_user_id: string; subject_user_id: string }>(`SELECT actor_user_id, subject_user_id FROM audit_log WHERE action = $1 ORDER BY id`, [action])).rows;

beforeAll(async () => {
  db = await startDatabase();
  await runMigrations(db.owner);
  owner = new pg.Pool({ ...db.owner, max: 3 });
  app = new pg.Pool({ ...db.app, max: 3 });

  for (const [id, name] of [
    [orgId, 'Org privacy'],
    [otherOrgId, 'Org other'],
  ] as const)
    await owner.query(`INSERT INTO organizations (id, name, country, invite_code) VALUES ($1, $2, 'ES', $3)`, [id, name, `INV-${randomUUID()}`]);
  const members: [string, Role, string, string | null][] = [
    [ids.admin, 'admin', orgId, 'admin'],
    [ids.coordinator, 'coordinator', orgId, 'coord'],
    [ids.rescuer, 'rescuer', orgId, 'ficuno BSC'],
    [ids.other, 'rescuer', orgId, 'ficdos BSC'],
    [ids.stranger, 'admin', otherOrgId, 'admin'],
  ];
  for (const [id, role, org, alias] of members) {
    await owner.query(`INSERT INTO users (id, email, password_hash, display_name, account_status) VALUES ($1, $2, 'x', 'Fictitious', 'active')`, [id, `${role}-${randomUUID()}@example.org`]);
    await owner.query(`INSERT INTO memberships (organization_id, user_id, role, alias) VALUES ($1, $2, $3, $4)`, [org, id, role, alias]);
  }
  await owner.query(
    `INSERT INTO rescuer_profiles (id, organization_id, user_id, full_name, status, completed_at) VALUES ($1, $2, $3, 'Fictitious one', 'complete', now()), ($4, $2, $5, 'Fictitious two', 'complete', now())`,
    [ids.profile, orgId, ids.rescuer, ids.otherProfile, ids.other],
  );
  await owner.query(`INSERT INTO rescuer_contact (profile_id, organization_id, phone) VALUES ($1, $3, '600000001'), ($2, $3, '600000002')`, [ids.profile, ids.otherProfile, orgId]);
  for (const profile of [ids.profile, ids.otherProfile])
    await owner.query(
      `INSERT INTO rescuer_sensitive (profile_id, organization_id, document_type, document_enc, document_hash, address_enc, key_id) VALUES ($1, $2, 'dni', $3, $4, $5, 1)`,
      [profile, orgId, randomBytes(32), randomBytes(32), randomBytes(48)],
    );
  await owner.query(
    `INSERT INTO files (id, organization_id, owner_user_id, purpose, content_type, size_bytes, storage_key, sha256, created_by) VALUES ($1, $2, $3, 'certificate', 'application/pdf', 10, $4, $5, $3)`,
    [ids.file, orgId, ids.rescuer, `cert-${randomUUID()}`, randomBytes(32)],
  );
  await owner.query(`INSERT INTO skills (organization_id, profile_id, name, kind, certificate_file_id) VALUES ($1, $2, 'First aid', 'course', $3)`, [orgId, ids.profile, ids.file]);
  await owner.query(`INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [randomBytes(32), ids.rescuer]);

  const mission = (id: string) =>
    owner.query(
      `INSERT INTO missions (id, organization_id, name, coordinator_id, status, target, target_source, created_by, activated_at)
       VALUES ($1, $2, $3, $4, 'active', ST_SetSRID(ST_MakePoint(0.1, 42.6, 2000), 4326), 'map', $4, now())`,
      [id, orgId, `Mission ${id.slice(0, 6)}`, ids.coordinator],
    );
  await mission(ids.active);
  await mission(ids.closed);
  // In the mission that will be closed: accepted and confirmed (history, INV-21). In the active one: an open offer (D-P5).
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO participations (organization_id, mission_id, user_id, status, origin, decided_by, decided_at) VALUES ($1, $2, $3, 'accepted', 'coordinator', $4, now()) RETURNING id`,
    [orgId, ids.closed, ids.rescuer, ids.coordinator],
  );
  await owner.query(`UPDATE participations SET participated = true, attendance_confirmed_by = $2, attendance_confirmed_at = now() WHERE id = $1`, [rows[0]!.id, ids.coordinator]);
  await owner.query(`UPDATE missions SET status = 'closed', closed_at = now() WHERE id = $1`, [ids.closed]);
  await owner.query(`INSERT INTO participations (organization_id, mission_id, user_id, status, origin, offered_at) VALUES ($1, $2, $3, 'pending', 'volunteer', now())`, [orgId, ids.active, ids.rescuer]);
  await owner.query(`INSERT INTO participations (organization_id, mission_id, user_id, status, origin, offered_at) VALUES ($1, $2, $3, 'pending', 'volunteer', now())`, [orgId, ids.active, ids.other]);
});

afterAll(async () => {
  await owner?.end();
  await app?.end();
  await db?.stop();
});

describe('INV-19: the administrator reads sensitive data only through the audited function', () => {
  it('a read leaves exactly one row with actor and subject, in the same transaction', async () => {
    await asApp(ctx(ids.admin, 'admin'), async (client) => {
      const before = (await auditRows(client, 'sensitive_data_read')).length;
      const { rows } = await client.query('SELECT * FROM read_rescuer_sensitive($1)', [ids.profile]);
      expect(rows).toHaveLength(1);
      expect(rows[0].document_type).toBe('dni');
      const after = await auditRows(client, 'sensitive_data_read');
      expect(after).toHaveLength(before + 1);
      expect(after.at(-1)).toEqual({ actor_user_id: ids.admin, subject_user_id: ids.rescuer });
    });
  });

  it('a profile of another organization gives no_data_found and leaves no row', async () => {
    await asApp(ctx(ids.stranger, 'admin', otherOrgId), async (client) => {
      await client.query('SAVEPOINT s');
      await expect(client.query('SELECT * FROM read_rescuer_sensitive($1)', [ids.profile])).rejects.toMatchObject({ code: 'P0002' });
      await client.query('ROLLBACK TO SAVEPOINT s');
    });
    expect(await auditRows(owner, 'sensitive_data_read')).toHaveLength(0);
  });

  it('a coordinator and a rescuer get insufficient_privilege', async () => {
    for (const [user, role] of [
      [ids.coordinator, 'coordinator'],
      [ids.other, 'rescuer'],
    ] as const)
      await asApp(ctx(user, role), async (client) => {
        await expect(client.query('SELECT * FROM read_rescuer_sensitive($1)', [ids.profile])).rejects.toMatchObject({ code: '42501' });
      });
  });

  it('the administrator cannot read rescuer_sensitive directly (0 rows, INV-18)', async () => {
    await asApp(ctx(ids.admin, 'admin'), async (client) => {
      expect((await client.query('SELECT * FROM rescuer_sensitive')).rows).toHaveLength(0);
    });
  });
});

describe('list_my_access_log (D-P8)', () => {
  it('returns only my rows of the two actions, with the alias and role of the actor and the total', async () => {
    const client = await owner.connect();
    try {
      await client.query('BEGIN');
      const row = (action: string, actor: string, subject: string) =>
        client.query(`INSERT INTO audit_log (organization_id, entity_type, entity_id, action, actor_user_id, subject_user_id, occurred_at) VALUES ($1, 'x', NULL, $2, $3, $4, now() - $5::interval)`, [
          orgId,
          action,
          actor,
          subject,
          `${Math.floor(Math.random() * 1000)} seconds`,
        ]);
      await row('sensitive_data_read', ids.admin, ids.rescuer);
      await row('certificate_opened', ids.coordinator, ids.rescuer);
      await row('certificate_opened', ids.coordinator, ids.other); // someone else's
      await row('role_changed', ids.admin, ids.rescuer); // not an access
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    await asApp(ctx(ids.rescuer, 'rescuer'), async (client) => {
      const { rows } = await client.query('SELECT * FROM list_my_access_log(10, 0)');
      expect(rows).toHaveLength(2);
      expect(rows.map((r) => [r.action, r.actor_alias, r.actor_role, r.actor_anonymized, Number(r.total)]).sort()).toEqual([
        ['certificate_opened', 'coord', 'coordinator', false, 2],
        ['sensitive_data_read', 'admin', 'admin', false, 2],
      ]);
      expect((await client.query('SELECT * FROM list_my_access_log(1, 1)')).rows).toHaveLength(1);
      // the rescuer still cannot read the staff's memberships by themselves
      expect((await client.query('SELECT alias FROM memberships WHERE user_id = $1', [ids.admin])).rows).toHaveLength(0);
    });
    await asApp(ctx(ids.stranger, 'admin', otherOrgId), async (client) => {
      expect((await client.query('SELECT * FROM list_my_access_log(10, 0)')).rows).toHaveLength(0);
    });
  });
});

describe('INV-22: deleting my data keeps participations and the audit log', () => {
  it('erases the personal data, the alias and the open offers, and anonymizes the account', async () => {
    const auditBefore = Number((await owner.query('SELECT count(*) AS n FROM audit_log')).rows[0].n);
    const keys = await asApp(ctx(ids.rescuer, 'rescuer'), async (client) => {
      const { rows } = await client.query<{ delete_own_rescuer_data: string }>('SELECT * FROM delete_own_rescuer_data()');
      // what the transaction sees before it is rolled back: the closed mission's row is intact, the open offer is withdrawn (D-P5)
      const parts = (await client.query(`SELECT mission_id, status, participated FROM participations WHERE user_id = $1 ORDER BY status`, [ids.rescuer])).rows;
      expect(parts).toEqual([
        { mission_id: ids.closed, status: 'accepted', participated: true },
        { mission_id: ids.active, status: 'withdrawn', participated: null },
      ]);
      return rows.map((r) => r.delete_own_rescuer_data);
    });
    expect(keys).toHaveLength(1);

    // Now for real, committed, and checked as the owner.
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true), set_config('app.role', 'rescuer', true)`, [orgId, ids.rescuer]);
      await client.query('SELECT * FROM delete_own_rescuer_data()');
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    const one = async (q: string, params: unknown[] = [ids.rescuer]) => (await owner.query(q, params)).rows;
    expect(await one(`SELECT status, participated FROM participations WHERE user_id = $1 ORDER BY status`)).toEqual([
      { status: 'accepted', participated: true },
      { status: 'withdrawn', participated: null },
    ]);
    expect(await one(`SELECT alias, status FROM memberships WHERE user_id = $1`)).toEqual([{ alias: null, status: 'disabled' }]);
    expect(await one(`SELECT 1 FROM rescuer_contact WHERE profile_id = $1`, [ids.profile])).toHaveLength(0);
    expect(await one(`SELECT 1 FROM rescuer_sensitive WHERE profile_id = $1`, [ids.profile])).toHaveLength(0);
    expect(await one(`SELECT 1 FROM skills WHERE profile_id = $1`, [ids.profile])).toHaveLength(0);
    expect(await one(`SELECT 1 FROM sessions WHERE user_id = $1`)).toHaveLength(0);
    expect(await one(`SELECT deleted_at IS NOT NULL AS gone FROM files WHERE id = $1`, [ids.file])).toEqual([{ gone: true }]);
    expect(await one(`SELECT status, full_name FROM rescuer_profiles WHERE id = $1`, [ids.profile])).toEqual([{ status: 'deleted', full_name: 'Participante anónimo' }]);
    const [user] = await one(`SELECT email, display_name, account_status, anonymized_at IS NOT NULL AS anonymized FROM users WHERE id = $1`);
    expect(user).toEqual({ email: `eliminado-${ids.rescuer}@invalid.onway`, display_name: 'Participante anónimo', account_status: 'disabled', anonymized: true });

    // the audit log only grows: the earlier rows are still there and the deletion is recorded without data
    const auditAfter = Number((await owner.query('SELECT count(*) AS n FROM audit_log')).rows[0].n);
    expect(auditAfter).toBe(auditBefore + 1);
    const [deleted] = await one(`SELECT actor_user_id, subject_user_id, detail FROM audit_log WHERE action = 'personal_data_deleted'`, []);
    expect(deleted).toEqual({ actor_user_id: ids.rescuer, subject_user_id: ids.rescuer, detail: {} });

    // the other rescuer's offer is untouched
    expect(await one(`SELECT status FROM participations WHERE user_id = $1`, [ids.other])).toEqual([{ status: 'pending' }]);
  });

  it('a second call finds no profile to delete', async () => {
    await asApp(ctx(ids.rescuer, 'rescuer'), async (client) => {
      await expect(client.query('SELECT * FROM delete_own_rescuer_data()')).rejects.toMatchObject({ code: 'P0002' });
    });
  });
});
