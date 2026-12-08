import { Inject, Injectable } from '@nestjs/common';
import { AuditAction, type ListAuditLogQuery, type OperationOutput } from '@onway/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Principal } from '../common/operation.js';
import { DatabaseService } from '../db/database.service.js';
import { isoUtc, viewerOf } from '../missions/mission-support.js';

type Query = z.infer<typeof ListAuditLogQuery>;
type Page = OperationOutput<'listAuditLog'>;
type Action = Page['items'][number]['action'];

/** What the register shows (D-P7): access to personal data and changes of account. Missions, routes and teams have their own histories. */
const ACTIONS: readonly string[] = AuditAction.options;
const ACCESS_TO_PERSONAL_DATA = ['sensitive_data_read', 'certificate_opened'];

interface Row {
  id: string;
  occurred_at: string;
  action: Action;
  actor_id: string | null;
  actor_name: string | null;
  subject_id: string | null;
  subject_name: string | null;
  total: number;
}

/**
 * The register of accesses and account changes of the organization (RF-813, doc 02 §3.10). Only the administrator: `audit_select` gives
 * them the whole organization. Actor and subject by name (D-AL1): the administrator manages identities. Newest first, with the id as the
 * tie-break so that the pages are stable.
 */
@Injectable()
export class AuditLogService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async list(principal: Principal, query: Query): Promise<Page> {
    const { orgId } = viewerOf(principal);
    const actions = query.onlyAccessToPersonalData ? ACCESS_TO_PERSONAL_DATA : ACTIONS;
    const filters: SQL[] = [
      sql`a.organization_id = ${orgId}::uuid`,
      sql`a.action IN (${sql.join(
        actions.map((action) => sql`${action}`),
        sql`, `,
      )})`,
    ];
    if (query.action) filters.push(sql`a.action = ${query.action}`);
    if (query.userId) filters.push(sql`a.subject_user_id = ${query.userId}::uuid`);
    if (query.from) filters.push(sql`a.occurred_at >= ${query.from}::timestamptz`);
    if (query.to) filters.push(sql`a.occurred_at <= ${query.to}::timestamptz`);
    const where = sql.join(filters, sql` AND `);
    const read = async (limit: number, offset: number) =>
      (
        await this.database.current().execute(sql`
          SELECT a.id::text AS id, ${sql.raw(isoUtc('a.occurred_at'))} AS occurred_at, a.action,
                 actor.id AS actor_id, actor.display_name AS actor_name, subject.id AS subject_id, subject.display_name AS subject_name,
                 count(*) OVER ()::int AS total
            FROM audit_log a
            LEFT JOIN users actor ON actor.id = a.actor_user_id
            LEFT JOIN users subject ON subject.id = a.subject_user_id
           WHERE ${where}
           ORDER BY a.occurred_at DESC, a.id DESC
           LIMIT ${limit} OFFSET ${offset}`)
      ).rows as unknown as Row[];
    const rows = await read(query.pageSize, (query.page - 1) * query.pageSize);
    const total = rows[0]?.total ?? (query.page > 1 ? ((await read(1, 0))[0]?.total ?? 0) : 0);
    return {
      items: rows.map((row) => ({
        id: Number(row.id),
        occurredAt: row.occurred_at,
        action: row.action,
        actor: row.actor_id === null ? null : { id: row.actor_id, displayName: row.actor_name! },
        subject: row.subject_id === null ? null : { id: row.subject_id, displayName: row.subject_name! },
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }
}
