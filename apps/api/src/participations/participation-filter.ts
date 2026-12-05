import type { ParticipationFilter } from '@onway/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';

export type Filter = z.infer<typeof ParticipationFilter>;

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * The rows of the volunteers' inbox (RF-803): `pa` is the participation and `ms` the person's membership, where the alias lives (D-35).
 * The inbox and the «select the N results» of a bulk action (doc 03 §8.6.7) use this same condition, so both are the same set.
 */
export const PARTICIPATIONS_FROM = sql`participations pa JOIN memberships ms ON ms.organization_id = pa.organization_id AND ms.user_id = pa.user_id`;

/** Active teams of the person, as `TeamRef` (RN-21: name and locality). The team filters look at the same teams. */
const activeTeam = (alias: string) =>
  sql.raw(`team_members ${alias}m JOIN teams ${alias} ON ${alias}.id = ${alias}m.team_id AND ${alias}.organization_id = ${alias}m.organization_id AND ${alias}.status = 'active'`);

export const TEAMS_OF_PERSON = sql`COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'locality', t.locality) ORDER BY lower(t.name), t.id)
  FROM ${activeTeam('t')} WHERE tm.user_id = pa.user_id AND tm.organization_id = pa.organization_id), '[]'::json)`;

export function participationWhere(orgId: string, missionId: string, filter: Filter): SQL {
  const conditions: SQL[] = [sql`pa.organization_id = ${orgId}::uuid`, sql`pa.mission_id = ${missionId}::uuid`, sql`pa.status = ${filter.status}::participation_status`];
  if (filter.teamId) {
    conditions.push(sql`EXISTS (SELECT 1 FROM ${activeTeam('f')} WHERE fm.user_id = pa.user_id AND fm.organization_id = pa.organization_id AND f.id = ${filter.teamId}::uuid)`);
  }
  if (filter.locality) {
    conditions.push(sql`EXISTS (SELECT 1 FROM ${activeTeam('l')} WHERE lm.user_id = pa.user_id AND lm.organization_id = pa.organization_id AND lower(l.locality) = lower(${filter.locality}))`);
  }
  if (filter.q) conditions.push(sql`ms.alias ILIKE ${likePattern(filter.q)}`);
  return sql.join(conditions, sql` AND `);
}
