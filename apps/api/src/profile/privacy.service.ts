import { Inject, Injectable } from '@nestjs/common';
import { DataExport, type OperationOutput } from '@onway/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import type { Principal } from '../common/operation.js';
import { DatabaseService, type Tx } from '../db/database.service.js';
import { memberships, rescuerContact, teamMembers, teams, users } from '../db/schema.js';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage.js';
import { AuthService } from '../identity/auth.service.js';
import { isoUtc } from '../missions/mission-support.js';
import { missionHistoryOf } from './history-query.js';
import { ProfileService } from './profile.service.js';
import { listSkillsOf } from './skill-rows.js';

type Page = { page: number; pageSize: number };
type AccessLogPage = OperationOutput<'listMyAccessLog'>;
type Export = z.infer<typeof DataExport>;

/** Larger than any real list of one person (the access log function gives at most 200 a call): the export holds everything. */
const ALL = 200;

interface ParticipationRow {
  mission_id: string;
  mission_name: string;
  status: Export['participations'][number]['status'];
  origin: Export['participations'][number]['origin'];
  offered_at: string | null;
  decided_at: string | null;
  participated: boolean | null;
}

interface AccessRow {
  occurred_at: string;
  action: AccessLogPage['items'][number]['action'];
  actor_user_id: string | null;
  actor_alias: string | null;
  actor_role: string | null;
  actor_anonymized: boolean | null;
  total: number;
}

/**
 * «Mis datos y privacidad» (RF-809, RF-812, doc 02 §3.9): the rescuer's own history, who accessed their data, the download of all of
 * it and the deletion. Everything is about the person of the session; nobody else's data goes through here.
 */
@Injectable()
export class PrivacyService {
  constructor(
    @Inject(ProfileService) private readonly profiles: ProfileService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** RF-809, INV-21. */
  history(tx: Tx, principal: Principal, page: Page): Promise<OperationOutput<'listMyHistory'>> {
    return missionHistoryOf(tx, orgOf(principal), principal.userId, page);
  }

  /**
   * Who read my sensitive data (INV-19) or opened my certificates (INV-26), by alias and role (D-35, D-P2). The rescuer cannot read the
   * staff's memberships, so `list_my_access_log` (0016, D-P8) resolves them and only ever answers about the caller.
   */
  async accessLog(tx: Tx, principal: Principal, page: Page): Promise<AccessLogPage> {
    orgOf(principal);
    const read = async (limit: number, offset: number) =>
      (
        await tx.execute(sql`
        SELECT ${sql.raw(isoUtc('occurred_at'))} AS occurred_at, action, actor_user_id, actor_alias, actor_role::text AS actor_role, actor_anonymized, total::int AS total
          FROM list_my_access_log(${limit}, ${offset})`)
      ).rows as unknown as AccessRow[];
    const rows = await read(page.pageSize, (page.page - 1) * page.pageSize);
    const total = rows[0]?.total ?? (page.page > 1 ? ((await read(1, 0))[0]?.total ?? 0) : 0);
    return {
      items: rows.map((row) => ({
        occurredAt: row.occurred_at,
        action: row.action,
        actor: row.actor_user_id === null ? null : { id: row.actor_user_id, alias: row.actor_alias, anonymized: row.actor_anonymized ?? false },
        actorRole: row.actor_role === 'admin' || row.actor_role === 'coordinator' ? row.actor_role : null,
      })),
      page: page.page,
      pageSize: page.pageSize,
      total,
    };
  }

  /**
   * RF-812, the right of access: everything the application keeps about the person, in one JSON (`DataExport`). It is the holder who
   * asks, so document and address go complete (D-P3); the certificate files themselves do not, only whether there is one.
   */
  async exportData(tx: Tx, principal: Principal): Promise<Export> {
    const orgId = orgOf(principal);
    const profile = await this.profiles.ownProfile(tx, principal);
    const [account] = await tx
      .select({ email: users.email, displayName: users.displayName, locale: users.locale, role: memberships.role, alias: memberships.alias })
      .from(users)
      .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.organizationId, orgId)))
      .where(eq(users.id, principal.userId))
      .limit(1);
    const [contact] = await tx.select({ phone: rescuerContact.phone }).from(rescuerContact).where(eq(rescuerContact.profileId, profile.id)).limit(1);
    const sensitive = await this.profiles.sensitive(tx, principal);
    const ownTeams = await tx
      .select({ id: teams.id, name: teams.name, locality: teams.locality })
      .from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(and(eq(teamMembers.userId, principal.userId), eq(teams.status, 'active')))
      .orderBy(teams.name);
    const { rows: participationRows } = await tx.execute(sql`
      SELECT pa.mission_id, m.name AS mission_name, pa.status::text AS status, pa.origin::text AS origin,
             ${sql.raw(isoUtc('pa.offered_at'))} AS offered_at, ${sql.raw(isoUtc('pa.decided_at'))} AS decided_at, pa.participated
        FROM participations pa JOIN missions m ON m.id = pa.mission_id
       WHERE pa.organization_id = ${orgId}::uuid AND pa.user_id = ${principal.userId}::uuid
       ORDER BY pa.created_at, pa.id`);

    const history: Export['history'] = [];
    for (let page = 1; ; page++) {
      const chunk = await missionHistoryOf(tx, orgId, principal.userId, { page, pageSize: ALL });
      history.push(...chunk.items);
      if (history.length >= chunk.total || chunk.items.length === 0) break;
    }
    const accessLog: Export['accessLog'] = [];
    for (let page = 1; ; page++) {
      const chunk = await this.accessLog(tx, principal, { page, pageSize: ALL });
      accessLog.push(...chunk.items);
      if (accessLog.length >= chunk.total || chunk.items.length === 0) break;
    }

    return DataExport.parse({
      exportedAt: this.clock.now().toISOString(),
      account: { email: account!.email, displayName: account!.displayName, locale: account!.locale, role: account!.role, alias: account!.alias },
      profile: { status: profile.status, fullName: profile.fullName, phone: contact?.phone ?? null, document: sensitive.document, address: sensitive.address },
      skills: (await listSkillsOf(tx, profile.id)).map(({ id: _id, ...skill }) => skill),
      teams: ownTeams,
      participations: (participationRows as unknown as ParticipationRow[]).map((row) => ({
        missionId: row.mission_id,
        missionName: row.mission_name,
        status: row.status,
        origin: row.origin,
        offeredAt: row.offered_at,
        decidedAt: row.decided_at,
        participated: row.participated,
      })),
      history,
      accessLog,
    });
  }

  /**
   * RF-812, INV-22, doc 03 §8.10. After the password, `delete_own_rescuer_data()` erases the personal data, anonymizes the account, drops
   * the alias and withdraws the open offers (0016, D-P1, D-P5), closes the sessions and records it; participations stay. The certificate
   * files leave the storage only once that is committed (D-P6): a rollback must not lose a file whose row still points at it.
   */
  async deleteData(tx: Tx, principal: Principal, password: string): Promise<void> {
    orgOf(principal);
    await this.profiles.ownProfile(tx, principal);
    await this.auth.confirmPassword(tx, principal, password);
    const { rows } = await tx.execute(sql`SELECT delete_own_rescuer_data() AS key`);
    for (const { key } of rows as unknown as { key: string }[]) this.database.afterCommit(() => this.storage.delete(key));
  }
}

function orgOf(principal: Principal): string {
  if (!principal.orgId) throw new DomainError('ACCOUNT_PENDING');
  return principal.orgId;
}
