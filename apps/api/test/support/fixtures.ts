// Fictitious data created as `onway_owner` (rule 10: nothing here is real). Each call makes new ids, so
// test files do not collide on the shared database.
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { hashPassword } from '../../src/identity/password.js';
import type { DbConnection } from '../../src/db/config.js';

export type Role = 'admin' | 'coordinator' | 'rescuer';

export interface Member {
  userId: string;
  orgId: string;
  role: Role;
  email: string;
  /** Fictitious password, set only when the account was created able to log in. */
  password?: string;
  /** `memberships.alias` as created (`null` without the `alias` option). */
  alias?: string | null;
}

/** One fictitious password for the tests that log in (rule 10: nothing real). */
export const TEST_PASSWORD = 'fictitious-test-password-1';
const hashes = new Map<string, Promise<string>>();
const hashOf = (password: string) => {
  if (!hashes.has(password)) hashes.set(password, hashPassword(password));
  return hashes.get(password)!;
};

export interface MemberOptions {
  /** Gives the account a real Argon2id hash of this password so it can log in. */
  password?: string;
  profile?: 'incomplete' | 'complete';
  /** Sets `memberships.alias` (as `set_member_alias` would): a given one, or `true` for a random one of letters only. */
  alias?: string | true;
}

/** A random alias that fits the `memberships.alias` check (lowercase letters only). */
const randomAlias = () => Array.from(randomBytes(10), (byte) => String.fromCharCode(97 + (byte % 26))).join('');

export class Fixtures {
  private readonly pool: pg.Pool;

  constructor(owner: DbConnection) {
    this.pool = new pg.Pool({ ...owner, max: 2 });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async query<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
    return (await this.pool.query<T>(text, values)).rows;
  }

  async organization(name = 'Org'): Promise<string> {
    const [row] = await this.query<{ id: string }>(`INSERT INTO organizations (name, country, invite_code) VALUES ($1, 'ES', $2) RETURNING id`, [
      `${name} ${randomBytes(3).toString('hex')}`,
      `INV-${randomBytes(8).toString('hex')}`,
    ]);
    return row!.id;
  }

  async member(orgId: string, role: Role, accountStatus: 'pending' | 'active' | 'rejected' | 'disabled' = 'active', options: MemberOptions = {}): Promise<Member> {
    const email = `${role}-${randomUUID()}@example.org`;
    const hash = options.password ? await hashOf(options.password) : 'not-a-real-hash';
    const [user] = await this.query<{ id: string }>(`INSERT INTO users (email, password_hash, display_name, account_status) VALUES ($1, $2, $3, $4) RETURNING id`, [
      email,
      hash,
      `Fictitious ${role}`,
      accountStatus,
    ]);
    const alias = options.alias === true ? randomAlias() : (options.alias ?? null);
    await this.query(`INSERT INTO memberships (organization_id, user_id, role, status, alias) VALUES ($1, $2, $3, $4, $5)`, [
      orgId,
      user!.id,
      role,
      accountStatus === 'active' ? 'active' : 'disabled',
      alias,
    ]);
    if (role === 'rescuer') {
      const complete = options.profile === 'complete';
      await this.query(`INSERT INTO rescuer_profiles (organization_id, user_id, full_name, status, completed_at) VALUES ($1, $2, 'Fictitious Rescuer', $3, ${complete ? 'now()' : 'NULL'})`, [
        orgId,
        user!.id,
        complete ? 'complete' : 'incomplete',
      ]);
    }
    return { userId: user!.id, orgId, role, email, alias, ...(options.password ? { password: options.password } : {}) };
  }

  /** An account that asked to join (or was turned down): it has a signup request and no membership (INV-25). */
  async applicant(orgId: string, status: 'pending' | 'rejected' = 'pending', options: MemberOptions = {}): Promise<Member> {
    const email = `applicant-${randomUUID()}@example.org`;
    const hash = options.password ? await hashOf(options.password) : 'not-a-real-hash';
    const [user] = await this.query<{ id: string }>(`INSERT INTO users (email, password_hash, display_name, account_status) VALUES ($1, $2, 'Fictitious applicant', $3) RETURNING id`, [
      email,
      hash,
      status,
    ]);
    await this.query(`INSERT INTO signup_requests (organization_id, user_id, status, decided_at) VALUES ($1, $2, $3, ${status === 'pending' ? 'NULL' : 'now()'})`, [orgId, user!.id, status]);
    return { userId: user!.id, orgId, role: 'rescuer', email, ...(options.password ? { password: options.password } : {}) };
  }

  async team(
    orgId: string,
    name = 'Team',
    code = `${randomBytes(2)
      .toString('base64url')
      .replace(/[^A-Za-z0-9]/g, 'x')
      .slice(0, 3)
      .toUpperCase()
      .padEnd(3, 'X')}`,
  ): Promise<string> {
    const [row] = await this.query<{ id: string }>(`INSERT INTO teams (organization_id, name, locality, code) VALUES ($1, $2, 'Locality', $3) RETURNING id`, [
      orgId,
      `${name} ${randomBytes(3).toString('hex')}`,
      code,
    ]);
    return row!.id;
  }

  async addToTeam(teamId: string, member: Member): Promise<void> {
    await this.query(`INSERT INTO team_members (team_id, user_id, organization_id) VALUES ($1, $2, $3)`, [teamId, member.userId, member.orgId]);
  }

  /**
   * A participation made as `onway_owner`, reached the way the life cycle allows (doc 02 §5; the guard checks each step): an offer is
   * born Pendiente in an active mission; Aceptado comes from the coordinator (or a team, with `viaTeamId`); the rest from there.
   */
  async participation(
    missionId: string,
    member: Member,
    status: 'pending' | 'accepted' | 'not_selected' | 'withdrawn' | 'removed',
    decidedBy: string,
    options: { viaTeamId?: string; offeredAt?: string } = {},
  ): Promise<string> {
    if (status === 'accepted' || status === 'removed') {
      const origin = options.viaTeamId ? 'team' : 'coordinator';
      const [row] = await this.query<{ id: string }>(
        `INSERT INTO participations (organization_id, mission_id, user_id, status, origin, via_team_id, decided_by, decided_at) VALUES ($1, $2, $3, 'accepted', $4, $5, $6, now()) RETURNING id`,
        [member.orgId, missionId, member.userId, origin, options.viaTeamId ?? null, decidedBy],
      );
      if (status === 'removed') await this.query(`UPDATE participations SET status = 'removed' WHERE id = $1`, [row!.id]);
      return row!.id;
    }
    const [row] = await this.query<{ id: string }>(
      `INSERT INTO participations (organization_id, mission_id, user_id, status, origin, offered_at) VALUES ($1, $2, $3, 'pending', 'volunteer', COALESCE($4::timestamptz, now())) RETURNING id`,
      [member.orgId, missionId, member.userId, options.offeredAt ?? null],
    );
    if (status === 'withdrawn') await this.query(`UPDATE participations SET status = 'withdrawn' WHERE id = $1`, [row!.id]);
    if (status === 'not_selected') await this.query(`UPDATE participations SET status = 'not_selected', decided_by = $2, decided_at = now() WHERE id = $1`, [row!.id, decidedBy]);
    return row!.id;
  }

  /** The rescuer deletes their own data (INV-22, RF-812) through the same function as `deleteMyData`, with their context. Returns the certificate keys. */
  async anonymize(member: Member): Promise<string[]> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true), set_config('app.role', 'rescuer', true)`, [member.orgId, member.userId]);
      const { rows } = await client.query<{ key: string }>('SELECT delete_own_rescuer_data() AS key');
      await client.query('COMMIT');
      return rows.map((r) => r.key);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** An organization with one admin, one coordinator, one rescuer and a team holding the rescuer. */
  async fullOrganization(name: string) {
    const orgId = await this.organization(name);
    const admin = await this.member(orgId, 'admin');
    const coordinator = await this.member(orgId, 'coordinator');
    const rescuer = await this.member(orgId, 'rescuer');
    const teamId = await this.team(orgId);
    await this.addToTeam(teamId, rescuer);
    return { orgId, admin, coordinator, rescuer, teamId };
  }
}
