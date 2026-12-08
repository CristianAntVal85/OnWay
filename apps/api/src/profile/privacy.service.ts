import { Injectable } from '@nestjs/common';
import type { OperationOutput } from '@onway/contracts';
import { sql } from 'drizzle-orm';
import { DomainError } from '../common/domain-error.js';
import type { Principal } from '../common/operation.js';
import type { Tx } from '../db/database.service.js';
import { isoUtc } from '../missions/mission-support.js';
import { missionHistoryOf } from './history-query.js';

type Page = { page: number; pageSize: number };
type AccessLogPage = OperationOutput<'listMyAccessLog'>;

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
}

function orgOf(principal: Principal): string {
  if (!principal.orgId) throw new DomainError('ACCOUNT_PENDING');
  return principal.orgId;
}
