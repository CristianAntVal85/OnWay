import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { startDatabase, type TestDatabase } from './fixture.js';

// H6-voluntariado (T2): the invariants of a participation as the database already enforces them (0004, 0007, 0008, 0011), through the
// real `onway_app` login. INV-09 (a rescuer only creates their own offer, only in an active mission), INV-10 (only a coordinator decides),
// INV-12 (one per mission and person), INV-20 (an offer needs a complete profile), INV-27 (attendance only on accepted), the life cycle of
// doc 02 §5, INV-11 (a closed mission is frozen) and INV-28 (who reads the phone). No migration: this proves what is already there.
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
  incomplete: randomUUID(),
  stranger: randomUUID(),
  profile: randomUUID(),
  otherProfile: randomUUID(),
  planning: randomUUID(),
  active: randomUUID(),
  closed: randomUUID(),
};

type Role = 'admin' | 'coordinator' | 'rescuer';
type Who = 'admin' | 'coordinator' | 'rescuer' | 'other' | 'incomplete';
const roleOf: Record<Who, Role> = { admin: 'admin', coordinator: 'coordinator', rescuer: 'rescuer', other: 'rescuer', incomplete: 'rescuer' };
const as = (who: Who) => ({ orgId, userId: ids[who], role: roleOf[who] });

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

/** A volunteer's offer, as the rescuer would create it (origin volunteer, Pendiente). */
const offer = (client: pg.Pool | pg.PoolClient, missionId: string, userId: string) =>
  client.query<{ id: string }>(`INSERT INTO participations (organization_id, mission_id, user_id, status, origin, offered_at) VALUES ($1, $2, $3, 'pending', 'volunteer', now()) RETURNING id`, [
    orgId,
    missionId,
    userId,
  ]);

/** A participation added by the coordinator (Aceptado). */
const added = (client: pg.Pool | pg.PoolClient, missionId: string, userId: string) =>
  client.query<{ id: string }>(
    `INSERT INTO participations (organization_id, mission_id, user_id, status, origin, decided_by, decided_at) VALUES ($1, $2, $3, 'accepted', 'coordinator', $4, now()) RETURNING id`,
    [orgId, missionId, userId, ids.coordinator],
  );

const mission = (id: string, status: 'planning' | 'active') =>
  owner.query(
    `INSERT INTO missions (id, organization_id, name, coordinator_id, status, target, target_source, created_by, activated_at)
     VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint(0.1, 42.6, 2000), 4326), 'map', $4, ${status === 'active' ? 'now()' : 'NULL'})`,
    [id, orgId, `Mission ${status} ${randomUUID().slice(0, 6)}`, ids.coordinator, status],
  );

/** Leaves the owner's tables as they were after `fn` (each case starts from the same rows). */
async function scratch<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

let closedParticipation: string;

beforeAll(async () => {
  db = await startDatabase();
  await runMigrations(db.owner);
  owner = new pg.Pool({ ...db.owner, max: 3 });
  app = new pg.Pool({ ...db.app, max: 3 });

  for (const [id, name] of [
    [orgId, 'Org participations'],
    [otherOrgId, 'Org other'],
  ] as const)
    await owner.query(`INSERT INTO organizations (id, name, country, invite_code) VALUES ($1, $2, 'ES', $3)`, [id, name, `INV-${randomUUID()}`]);
  const members: [string, Role, string][] = [
    [ids.admin, 'admin', orgId],
    [ids.coordinator, 'coordinator', orgId],
    [ids.rescuer, 'rescuer', orgId],
    [ids.other, 'rescuer', orgId],
    [ids.incomplete, 'rescuer', orgId],
    [ids.stranger, 'coordinator', otherOrgId],
  ];
  for (const [id, role, org] of members) {
    await owner.query(`INSERT INTO users (id, email, password_hash, display_name, account_status) VALUES ($1, $2, 'x', 'Fictitious', 'active')`, [id, `${role}-${randomUUID()}@example.org`]);
    await owner.query(`INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3)`, [org, id, role]);
  }
  await owner.query(
    `INSERT INTO rescuer_profiles (id, organization_id, user_id, full_name, status, completed_at) VALUES ($1, $2, $3, 'Fictitious one', 'complete', now()), ($4, $2, $5, 'Fictitious two', 'complete', now())`,
    [ids.profile, orgId, ids.rescuer, ids.otherProfile, ids.other],
  );
  await owner.query(`INSERT INTO rescuer_profiles (organization_id, user_id, full_name) VALUES ($1, $2, 'Fictitious incomplete')`, [orgId, ids.incomplete]);
  await owner.query(`INSERT INTO rescuer_contact (profile_id, organization_id, phone) VALUES ($1, $3, '600000001'), ($2, $3, '600000002')`, [ids.profile, ids.otherProfile, orgId]);

  await mission(ids.planning, 'planning');
  await mission(ids.active, 'active');
  await mission(ids.closed, 'active');
  closedParticipation = (await added(owner, ids.closed, ids.rescuer)).rows[0]!.id;
  await owner.query(`UPDATE participations SET participated = true, attendance_confirmed_by = $2, attendance_confirmed_at = now() WHERE id = $1`, [closedParticipation, ids.coordinator]);
  await owner.query(`UPDATE missions SET status = 'closed', closed_at = now() WHERE id = $1`, [ids.closed]);
}, 180_000);

afterAll(async () => {
  await owner?.end();
  await app?.end();
  await db?.stop();
});

describe('INV-09: a rescuer only creates their own offer, only in an active mission', () => {
  it('a rescuer offers themselves in an active mission (Pendiente, volunteer)', async () => {
    const rows = await asApp(as('rescuer'), async (c) => (await offer(c, ids.active, ids.rescuer)).rows);
    expect(rows).toHaveLength(1);
  });

  it('not for somebody else', async () => {
    await expect(asApp(as('rescuer'), (c) => offer(c, ids.active, ids.other))).rejects.toThrow(/row-level security/);
  });

  it('not as accepted nor with another origin', async () => {
    await expect(asApp(as('rescuer'), (c) => added(c, ids.active, ids.rescuer))).rejects.toThrow(/row-level security/);
  });

  it('not in a mission in planning nor in a closed one (RN-15)', async () => {
    await expect(asApp(as('rescuer'), (c) => offer(c, ids.planning, ids.rescuer))).rejects.toThrow(/RN-15/);
    await expect(asApp(as('rescuer'), (c) => offer(c, ids.closed, ids.other))).rejects.toThrow(/RN-15|INV-11/);
  });

  it('a rescuer of another organization cannot write here (INV-01)', async () => {
    const stranger = { orgId: otherOrgId, userId: ids.stranger, role: 'rescuer' as const };
    // the guard (a BEFORE trigger) stops it first: the stranger is not a rescuer of this organization; the policy would too
    await expect(asApp(stranger, (c) => offer(c, ids.active, ids.stranger))).rejects.toThrow(/row-level security|Solo un rescatista activo/);
  });
});

describe('INV-10: only a coordinator decides on a participation', () => {
  it('the rescuer cannot accept their own offer', async () => {
    await expect(
      asApp(as('rescuer'), async (c) => {
        const id = (await offer(c, ids.active, ids.rescuer)).rows[0]!.id;
        await c.query(`UPDATE participations SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.rescuer]);
      }),
    ).rejects.toThrow(/row-level security/);
  });

  it('the rescuer withdraws and offers again (Pendiente ⇄ Retirado)', async () => {
    const statuses = await asApp(as('rescuer'), async (c) => {
      const id = (await offer(c, ids.active, ids.rescuer)).rows[0]!.id;
      await c.query(`UPDATE participations SET status = 'withdrawn' WHERE id = $1`, [id]);
      const after = (await c.query<{ status: string }>(`SELECT status FROM participations WHERE id = $1`, [id])).rows[0]!.status;
      await c.query(`UPDATE participations SET status = 'pending', offered_at = now() WHERE id = $1`, [id]);
      return [after, (await c.query<{ status: string }>(`SELECT status FROM participations WHERE id = $1`, [id])).rows[0]!.status];
    });
    expect(statuses).toEqual(['withdrawn', 'pending']);
  });

  it('the administrator reads the participations but changes none (0011: no update policy)', async () => {
    const result = await scratch(async (c) => {
      const id = (await offer(c, ids.active, ids.other)).rows[0]!.id;
      await c.query('COMMIT');
      try {
        return await asApp(as('admin'), async (a) => {
          const seen = (await a.query(`SELECT 1 FROM participations WHERE id = $1`, [id])).rowCount;
          const changed = (await a.query(`UPDATE participations SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.admin])).rowCount;
          return { seen, changed };
        });
      } finally {
        await c.query(`DELETE FROM participations WHERE id = $1`, [id]);
        await c.query('BEGIN');
      }
    });
    expect(result).toEqual({ seen: 1, changed: 0 });
  });

  it('the coordinator accepts a pending offer', async () => {
    const status = await asApp(as('coordinator'), async (c) => {
      const id = (await c.query<{ id: string }>(`INSERT INTO participations (organization_id, mission_id, user_id, status, origin, offered_at) VALUES ($1, $2, $3, 'pending', 'volunteer', now()) RETURNING id`, [orgId, ids.active, ids.other])).rows[0]!.id;
      await c.query(`UPDATE participations SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
      return (await c.query<{ status: string }>(`SELECT status FROM participations WHERE id = $1`, [id])).rows[0]!.status;
    });
    expect(status).toBe('accepted');
  });
});

describe('INV-12: one participation per mission and person', () => {
  it('a second row for the same person fails', async () => {
    await expect(
      asApp(as('rescuer'), async (c) => {
        await offer(c, ids.active, ids.rescuer);
        await offer(c, ids.active, ids.rescuer);
      }),
    ).rejects.toThrow(/duplicate key|unique/);
  });
});

describe('INV-20: an offer needs a complete profile', () => {
  it('a rescuer with an incomplete profile cannot offer', async () => {
    await expect(asApp(as('incomplete'), (c) => offer(c, ids.active, ids.incomplete))).rejects.toThrow(/INV-20/);
  });

  it('nor can the coordinator leave a Pendiente row for them', async () => {
    await expect(asApp(as('coordinator'), (c) => offer(c, ids.active, ids.incomplete))).rejects.toThrow(/INV-20/);
  });
});

describe('INV-27 and the life cycle (doc 02 §5)', () => {
  it('attendance cannot be set on a participation that is not accepted', async () => {
    await expect(
      asApp(as('coordinator'), async (c) => {
        const id = (await offer(c, ids.active, ids.other)).rows[0]!.id;
        await c.query(`UPDATE participations SET participated = true, attendance_confirmed_by = $2, attendance_confirmed_at = now() WHERE id = $1`, [id, ids.coordinator]);
      }),
    ).rejects.toThrow(/check constraint/);
  });

  it('removing an accepted one clears its attendance, and undoing brings it back as accepted without it (D-V4)', async () => {
    const rows = await asApp(as('coordinator'), async (c) => {
      const id = (await added(c, ids.active, ids.other)).rows[0]!.id;
      await c.query(`UPDATE participations SET participated = false, attendance_confirmed_by = $2, attendance_confirmed_at = now() WHERE id = $1`, [id, ids.coordinator]);
      await c.query(`UPDATE participations SET status = 'removed' WHERE id = $1`, [id]);
      const removed = (await c.query(`SELECT status, participated FROM participations WHERE id = $1`, [id])).rows[0];
      await c.query(`UPDATE participations SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
      const undone = (await c.query(`SELECT status, participated FROM participations WHERE id = $1`, [id])).rows[0];
      return [removed, undone];
    });
    expect(rows).toEqual([
      { status: 'removed', participated: null },
      { status: 'accepted', participated: null },
    ]);
  });

  it('valid transitions: pending → not_selected → pending (reconsider) → accepted', async () => {
    const status = await asApp(as('coordinator'), async (c) => {
      const id = (await offer(c, ids.active, ids.other)).rows[0]!.id;
      await c.query(`UPDATE participations SET status = 'not_selected', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
      await c.query(`UPDATE participations SET status = 'pending' WHERE id = $1`, [id]);
      await c.query(`UPDATE participations SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
      return (await c.query<{ status: string }>(`SELECT status FROM participations WHERE id = $1`, [id])).rows[0]!.status;
    });
    expect(status).toBe('accepted');
  });

  it('withdrawn → accepted is not a transition (nobody accepts who withdrew, D-V6)', async () => {
    await expect(
      asApp(as('coordinator'), async (c) => {
        const id = (await offer(c, ids.active, ids.other)).rows[0]!.id;
        await c.query(`UPDATE participations SET status = 'withdrawn' WHERE id = $1`, [id]);
        await c.query(`UPDATE participations SET status = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
      }),
    ).rejects.toThrow(/no permitida/);
  });

  it('not_selected → removed is not a transition (D-V3: only the accepted are removed)', async () => {
    await expect(
      asApp(as('coordinator'), async (c) => {
        const id = (await offer(c, ids.active, ids.other)).rows[0]!.id;
        await c.query(`UPDATE participations SET status = 'not_selected', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
        await c.query(`UPDATE participations SET status = 'removed' WHERE id = $1`, [id]);
      }),
    ).rejects.toThrow(/no permitida/);
  });
});

describe('INV-11: a closed mission accepts no change to its participations', () => {
  it('the coordinator cannot change the attendance nor add anybody', async () => {
    await expect(asApp(as('coordinator'), (c) => c.query(`UPDATE participations SET participated = false WHERE id = $1`, [closedParticipation]))).rejects.toThrow(/INV-11/);
    await expect(asApp(as('coordinator'), (c) => added(c, ids.closed, ids.other))).rejects.toThrow(/INV-11/);
  });

  it('and the confirmed attendance stays', async () => {
    const { rows } = await owner.query(`SELECT status, participated FROM participations WHERE id = $1`, [closedParticipation]);
    expect(rows[0]).toEqual({ status: 'accepted', participated: true });
  });
});

describe('INV-28: who reads the phone of a rescuer', () => {
  const phones = (who: Who) => asApp(as(who), async (c) => (await c.query<{ phone: string }>(`SELECT phone FROM rescuer_contact ORDER BY phone`)).rows.map((r) => r.phone));

  it('the coordinator reads it only of whom has a pending or accepted participation in the organization', async () => {
    // rescuer has an accepted participation (closed mission); other has none
    expect(await phones('coordinator')).toEqual(['600000001']);
  });

  it('a not selected participation does not open it', async () => {
    const seen = await scratch(async (c) => {
      const id = (await offer(c, ids.active, ids.other)).rows[0]!.id;
      await c.query(`UPDATE participations SET status = 'not_selected', decided_by = $2, decided_at = now() WHERE id = $1`, [id, ids.coordinator]);
      await c.query('COMMIT');
      try {
        return await phones('coordinator');
      } finally {
        // a not selected row cannot be deleted by the guard's rules, but the owner can tidy up
        await c.query(`DELETE FROM participations WHERE id = $1`, [id]);
        await c.query('BEGIN');
      }
    });
    expect(seen).toEqual(['600000001']);
  });

  it('the administrator reads all; a rescuer only their own', async () => {
    expect(await phones('admin')).toEqual(['600000001', '600000002']);
    expect(await phones('other')).toEqual(['600000002']);
  });
});
