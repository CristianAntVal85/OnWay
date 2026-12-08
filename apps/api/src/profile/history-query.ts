import type { OperationOutput } from '@onway/contracts';
import { sql } from 'drizzle-orm';
import type { Tx } from '../db/database.service.js';
import { isoUtc } from '../missions/mission-support.js';

type HistoryPage = OperationOutput<'listMyHistory'>;
type HistoryItem = HistoryPage['items'][number];

interface HistoryRow {
  mission_id: string;
  mission_name: string;
  target_label: string | null;
  activated_at: string | null;
  closed_at: string;
  team_id: string | null;
  team_name: string | null;
  team_locality: string | null;
  total: number;
}

/**
 * The mission history of a person (RF-809, doc 03 §8.9). It is a query and never a stored list (INV-21): the participations with
 * `participated = true` of missions that are `closed` now. A reopened mission leaves it until it is closed again (closing sets
 * `participated` again). The team is the one the person came in with, if any (D-P4). Used by the rescuer for themselves and by the
 * administrator (`listUserHistory`); row level security already limits both to their organization.
 */
export async function missionHistoryOf(tx: Tx, orgId: string, userId: string, page: { page: number; pageSize: number }): Promise<HistoryPage> {
  const { rows } = await tx.execute(sql`
    SELECT m.id AS mission_id, m.name AS mission_name, m.target_label,
           ${sql.raw(isoUtc('m.activated_at'))} AS activated_at, ${sql.raw(isoUtc('m.closed_at'))} AS closed_at,
           t.id AS team_id, t.name AS team_name, t.locality AS team_locality, count(*) OVER ()::int AS total
      FROM participations pa
      JOIN missions m ON m.id = pa.mission_id AND m.organization_id = pa.organization_id
      LEFT JOIN teams t ON t.id = pa.via_team_id AND t.organization_id = pa.organization_id
     WHERE pa.organization_id = ${orgId}::uuid AND pa.user_id = ${userId}::uuid AND pa.participated AND m.status = 'closed'
     ORDER BY m.closed_at DESC, m.id
     LIMIT ${page.pageSize} OFFSET ${(page.page - 1) * page.pageSize}`);
  const list = rows as unknown as HistoryRow[];
  const total = list[0]?.total ?? (page.page > 1 ? await countHistory(tx, orgId, userId) : 0);
  const items: HistoryItem[] = list.map((row) => ({
    missionId: row.mission_id,
    missionName: row.mission_name,
    targetLabel: row.target_label,
    activatedAt: row.activated_at,
    closedAt: row.closed_at,
    team: row.team_id === null ? null : { id: row.team_id, name: row.team_name!, locality: row.team_locality! },
  }));
  return { items, page: page.page, pageSize: page.pageSize, total };
}

/** Only for a page past the end, where the window function has no row to carry the total. */
async function countHistory(tx: Tx, orgId: string, userId: string): Promise<number> {
  const { rows } = await tx.execute(sql`
    SELECT count(*)::int AS total FROM participations pa JOIN missions m ON m.id = pa.mission_id
     WHERE pa.organization_id = ${orgId}::uuid AND pa.user_id = ${userId}::uuid AND pa.participated AND m.status = 'closed'`);
  return (rows as unknown as { total: number }[])[0]?.total ?? 0;
}
