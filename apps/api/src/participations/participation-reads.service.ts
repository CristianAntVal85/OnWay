import { Inject, Injectable } from '@nestjs/common';
import type { ListParticipationsQuery, OperationOutput } from '@onway/contracts';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { DomainError } from '../common/domain-error.js';
import type { Principal } from '../common/operation.js';
import { DatabaseService, type Tx } from '../db/database.service.js';
import { isoUtc, viewerOf } from '../missions/mission-support.js';
import { listSkillsOf } from '../profile/skill-rows.js';
import { PARTICIPATIONS_FROM, TEAMS_OF_PERSON, participationWhere } from './participation-filter.js';

type Query = z.infer<typeof ListParticipationsQuery>;
type ListItem = OperationOutput<'listParticipations'>['items'][number];

interface ItemRow {
  id: string;
  user_id: string;
  alias: string | null;
  anonymized: boolean;
  teams: ListItem['teams'];
  status: ListItem['status'];
  origin: ListItem['origin'];
  offered_at: string | null;
  decided_at: string | null;
}

/** Whoever deleted their data keeps their rows with the alias erased (INV-22, D-P1); the staff reads `users`. */
const ANONYMIZED = sql`EXISTS (SELECT 1 FROM users u WHERE u.id = pa.user_id AND u.anonymized_at IS NOT NULL)`;

/** The columns of a row of the inbox: alias, never the name (D-35, RN-21); nothing personal beyond it. */
const ITEM_COLUMNS = sql`pa.id, pa.user_id, ms.alias, ${ANONYMIZED} AS anonymized, ${TEAMS_OF_PERSON} AS teams, pa.status::text AS status, pa.origin::text AS origin,
  ${sql.raw(isoUtc('pa.offered_at'))} AS offered_at, ${sql.raw(isoUtc('pa.decided_at'))} AS decided_at`;

// Every person with a participation has a complete profile, so an alias (D-V7); an empty one is only a safety net for the contract.
const toItem = (row: ItemRow): ListItem => ({
  id: row.id,
  userId: row.user_id,
  alias: row.alias ?? '',
  anonymized: row.anonymized,
  teams: row.teams,
  status: row.status,
  origin: row.origin,
  offeredAt: row.offered_at,
  decidedAt: row.decided_at,
});

/**
 * What the staff reads of the volunteers and participants of a mission (RF-803, doc 03 §8.6): the inbox, the card of one volunteer and
 * the accepted ones for «¿Quién participó?». Lists carry only alias, teams and dates (RN-21, D-35); the card adds the real name, the
 * skills and, while this participation is Pending or Accepted, phone and email (INV-28). Never document, address nor history (INV-18).
 */
@Injectable()
export class ParticipationReadsService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get tx(): Tx {
    return this.database.current();
  }

  async list(principal: Principal, missionId: string, query: Query): Promise<OperationOutput<'listParticipations'>> {
    const { orgId } = viewerOf(principal);
    await this.assertMission(orgId, missionId);
    const where = participationWhere(orgId, missionId, query);
    const [counted] = (await this.tx.execute(sql`SELECT count(*)::int AS total FROM ${PARTICIPATIONS_FROM} WHERE ${where}`)).rows as { total: number }[];
    const { rows } = await this.tx.execute(sql`
      SELECT ${ITEM_COLUMNS} FROM ${PARTICIPATIONS_FROM} WHERE ${where}
       ORDER BY pa.offered_at DESC NULLS LAST, pa.decided_at DESC NULLS LAST, pa.id
       LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`);
    const [counts] = (
      await this.tx.execute(sql`
        SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'accepted')::int AS accepted,
               count(*) FILTER (WHERE status = 'not_selected')::int AS not_selected
          FROM participations WHERE organization_id = ${orgId} AND mission_id = ${missionId}`)
    ).rows as { pending: number; accepted: number; not_selected: number }[];
    return {
      items: (rows as unknown as ItemRow[]).map(toItem),
      page: query.page,
      pageSize: query.pageSize,
      total: counted?.total ?? 0,
      counts: { pending: counts!.pending, accepted: counts!.accepted, notSelected: counts!.not_selected },
    };
  }

  async card(principal: Principal, missionId: string, participationId: string): Promise<OperationOutput<'getParticipationCard'>> {
    const { orgId } = viewerOf(principal);
    const { rows } = await this.tx.execute(sql`
      SELECT ${ITEM_COLUMNS}, p.id AS profile_id, p.full_name, u.email, c.phone
        FROM ${PARTICIPATIONS_FROM}
        JOIN users u ON u.id = pa.user_id
        LEFT JOIN rescuer_profiles p ON p.user_id = pa.user_id AND p.organization_id = pa.organization_id
        LEFT JOIN rescuer_contact c ON c.profile_id = p.id AND pa.status IN ('pending', 'accepted')
       WHERE pa.organization_id = ${orgId} AND pa.mission_id = ${missionId} AND pa.id = ${participationId}
         AND pa.status IN ('pending', 'accepted', 'not_selected')`);
    const row = (rows as unknown as (ItemRow & { profile_id: string | null; full_name: string | null; email: string; phone: string | null })[])[0];
    if (!row) throw new DomainError('NOT_FOUND');
    // INV-28: the contact of THIS participation, only while it is Pending or Accepted (the policy would allow any participation of the organization).
    const contactAllowed = row.status === 'pending' || row.status === 'accepted';
    return {
      participation: toItem(row),
      fullName: row.full_name ?? '',
      skills: row.profile_id ? await listSkillsOf(this.tx, row.profile_id) : [],
      contact: contactAllowed && row.phone !== null ? { phone: row.phone, email: row.email } : null,
    };
  }

  /** RF-208: the accepted ones, by alias, for the checkboxes of the closing dialog. */
  async attendanceCandidates(principal: Principal, missionId: string): Promise<OperationOutput<'listAttendanceCandidates'>> {
    const { orgId } = viewerOf(principal);
    await this.assertMission(orgId, missionId);
    const { rows } = await this.tx.execute(sql`
      SELECT pa.id, ms.alias, ${ANONYMIZED} AS anonymized, ${TEAMS_OF_PERSON} AS teams FROM ${PARTICIPATIONS_FROM}
       WHERE pa.organization_id = ${orgId} AND pa.mission_id = ${missionId} AND pa.status = 'accepted'
       ORDER BY lower(ms.alias) NULLS LAST, pa.id`);
    return {
      items: (rows as unknown as { id: string; alias: string | null; anonymized: boolean; teams: ListItem['teams'] }[]).map((r) => ({
        participationId: r.id,
        alias: r.alias ?? '',
        anonymized: r.anonymized,
        teams: r.teams,
      })),
    };
  }

  /** A mission of the caller's organization, in any state (the staff reads all of them), or `NOT_FOUND` (INV-01). */
  private async assertMission(orgId: string, missionId: string): Promise<void> {
    const { rows } = await this.tx.execute(sql`SELECT 1 FROM missions WHERE id = ${missionId} AND organization_id = ${orgId}`);
    if (rows.length === 0) throw new DomainError('NOT_FOUND');
  }
}
