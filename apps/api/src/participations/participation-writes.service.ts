import { Inject, Injectable } from '@nestjs/common';
import type { AddMissionTeamsRequest, AddParticipantsRequest, BulkParticipationRequest, OperationOutput } from '@onway/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditWriter } from '../audit/audit.writer.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import type { Principal } from '../common/operation.js';
import { DatabaseService, type Tx } from '../db/database.service.js';
import { translateMissionWriteError } from '../missions/errors.js';
import { lockMission, viewerOf } from '../missions/mission-support.js';
import { PARTICIPATIONS_FROM, participationWhere } from './participation-filter.js';

type BulkBody = z.infer<typeof BulkParticipationRequest>;
type Action = BulkBody['action'];
type Status = 'pending' | 'accepted' | 'not_selected' | 'withdrawn' | 'removed';

/** D-V5: the state each action starts from; a row in any other state is skipped. `accept` from `removed` is the undo of a remove (D-V4). */
const FROM: Record<Action, Status[]> = {
  accept: ['pending', 'removed'],
  reject: ['pending'],
  reconsider: ['not_selected'],
  remove: ['accepted'],
};
const HISTORY: Record<Action, 'participation_accepted' | 'participation_rejected' | 'participation_reconsidered' | 'participation_removed'> = {
  accept: 'participation_accepted',
  reject: 'participation_rejected',
  reconsider: 'participation_reconsidered',
  remove: 'participation_removed',
};

const uuidList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** The issues of a `VALIDATION_FAILED` for the entries of a list that are not acceptable (as `addTeamMembers` does). */
const invalidEntries = (field: string, indexes: number[], message: string) =>
  new DomainError('VALIDATION_FAILED', 'Request validation failed', { issues: indexes.map((index) => ({ path: `${field}.${index}`, code: 'invalid_value', message })) });

/**
 * What the coordinator writes on the volunteers and participants of a mission (RF-802, RF-803, RF-804; doc 03 §8.6). Each call takes the
 * lock of the mission row (writers go one at a time, and a closed mission is `MISSION_CLOSED`, INV-11), changes everything in the request's
 * transaction (D-A4) and leaves one line in the history of the mission with counts and ids, never names (D-V8, INV-16).
 */
@Injectable()
export class ParticipationWritesService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditWriter) private readonly audit: AuditWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private get tx(): Tx {
    return this.database.current();
  }

  /**
   * Accept, reject, reconsider or remove in bulk (RF-803). With `mode: filter` the set is the inbox's for that filter minus `exceptIds`
   * (doc 03 §8.6.7). Rows not in the starting state of the action are skipped (`state_changed`), and ids that are not of this mission too
   * (`not_found`). Removing asks for the number the coordinator confirmed: if the removable rows are not that many, nothing changes (409).
   */
  async bulk(principal: Principal, missionId: string, body: BulkBody): Promise<OperationOutput<'bulkParticipations'>> {
    const viewer = viewerOf(principal);
    await this.openMission(viewer.orgId, missionId);

    let rows: { id: string; status: Status }[];
    const skipped: { id: string; reason: string }[] = [];
    if (body.selection.mode === 'ids') {
      const wanted = [...new Set(body.selection.ids)];
      const { rows: found } = await this.tx.execute(sql`
        SELECT id, status::text AS status FROM participations
         WHERE organization_id = ${viewer.orgId} AND mission_id = ${missionId} AND id IN (${uuidList(wanted)}) ORDER BY id FOR UPDATE`);
      rows = found as { id: string; status: Status }[];
      const known = new Set(rows.map((row) => row.id));
      for (const id of wanted) if (!known.has(id)) skipped.push({ id, reason: 'not_found' });
    } else {
      const except: SQL = body.selection.exceptIds.length > 0 ? sql` AND pa.id NOT IN (${uuidList(body.selection.exceptIds)})` : sql``;
      const { rows: found } = await this.tx.execute(sql`
        SELECT pa.id, pa.status::text AS status FROM ${PARTICIPATIONS_FROM}
         WHERE ${participationWhere(viewer.orgId, missionId, body.selection.filter)}${except} ORDER BY pa.id FOR UPDATE OF pa`);
      rows = found as { id: string; status: Status }[];
    }

    const eligible = rows.filter((row) => FROM[body.action].includes(row.status)).map((row) => row.id);
    for (const row of rows) if (!FROM[body.action].includes(row.status)) skipped.push({ id: row.id, reason: 'state_changed' });
    if (body.action === 'remove' && eligible.length !== body.expectedCount) {
      throw new DomainError('STALE_RESOURCE', `${eligible.length} participations can be removed, not ${body.expectedCount}`);
    }

    if (eligible.length > 0) {
      const now = this.clock.now().toISOString();
      const set =
        body.action === 'accept'
          ? sql`status = 'accepted', decided_by = ${viewer.userId}::uuid, decided_at = ${now}::timestamptz`
          : body.action === 'reject'
            ? sql`status = 'not_selected', decided_by = ${viewer.userId}::uuid, decided_at = ${now}::timestamptz`
            : body.action === 'reconsider'
              ? sql`status = 'pending', decided_by = NULL, decided_at = NULL`
              : sql`status = 'removed', decided_by = ${viewer.userId}::uuid, decided_at = ${now}::timestamptz`;
      try {
        await this.tx.execute(sql`UPDATE participations SET ${set} WHERE organization_id = ${viewer.orgId} AND mission_id = ${missionId} AND id IN (${uuidList(eligible)})`);
      } catch (error) {
        translateMissionWriteError(error);
      }
      await this.audit.recordMission({ orgId: viewer.orgId, missionId, action: HISTORY[body.action], actorUserId: viewer.userId, detail: { count: eligible.length } });
    }
    return { affected: eligible.length, skipped };
  }

  /**
   * RF-804: rescuers named one by one enter as Accepted (D-V6: an explicit decision, so Pending, Not selected and Removed become
   * Accepted too; Accepted and Withdrawn stay and count as already present). Only active rescuers with a complete profile (D-V7).
   */
  async addParticipants(principal: Principal, missionId: string, body: z.infer<typeof AddParticipantsRequest>): Promise<OperationOutput<'addParticipants'>> {
    const viewer = viewerOf(principal);
    await this.openMission(viewer.orgId, missionId);
    const eligible = await this.eligibleRescuers(viewer.orgId, body.userIds);
    const invalid = body.userIds.flatMap((id, index) => (eligible.has(id) ? [] : [index]));
    if (invalid.length > 0) throw invalidEntries('userIds', invalid, 'It must be an active rescuer of the organization with a complete profile');

    const result = await this.accept(
      viewer.orgId,
      missionId,
      viewer.userId,
      [...new Set(body.userIds)].map((userId) => ({ userId, viaTeamId: null })),
      ['pending', 'not_selected', 'removed'],
    );
    if (result.added > 0) await this.audit.recordMission({ orgId: viewer.orgId, missionId, action: 'participation_added', actorUserId: viewer.userId, detail: { count: result.added } });
    return result;
  }

  /**
   * RF-802: the teams are assigned to the mission and their members enter as Accepted (origin `team`). Members that are not active
   * rescuers with a complete profile are left out without an error (D-V7); of those who already had a participation, only the Pending
   * ones become Accepted (D-V6). An archived team, or one that is not of the organization, is invalid input.
   */
  async addTeams(principal: Principal, missionId: string, body: z.infer<typeof AddMissionTeamsRequest>): Promise<OperationOutput<'addMissionTeams'>> {
    const viewer = viewerOf(principal);
    await this.openMission(viewer.orgId, missionId);
    const teamIds = [...new Set(body.teamIds)];
    const { rows: found } = await this.tx.execute(sql`SELECT id FROM teams WHERE organization_id = ${viewer.orgId} AND status = 'active' AND id IN (${uuidList(teamIds)})`);
    const active = new Set((found as { id: string }[]).map((row) => row.id));
    const invalid = body.teamIds.flatMap((id, index) => (active.has(id) ? [] : [index]));
    if (invalid.length > 0) throw invalidEntries('teamIds', invalid, 'It must be an active team of the organization');

    try {
      for (const teamId of teamIds) {
        await this.tx.execute(sql`
          INSERT INTO mission_team_assignments (mission_id, team_id, organization_id, assigned_by) VALUES (${missionId}, ${teamId}, ${viewer.orgId}, ${viewer.userId})
          ON CONFLICT (mission_id, team_id) DO NOTHING`);
      }
    } catch (error) {
      translateMissionWriteError(error);
    }
    // Each member once, through the first of the teams (by name) that brings them.
    const { rows: members } = await this.tx.execute(sql`
      SELECT DISTINCT ON (tm.user_id) tm.user_id, tm.team_id FROM team_members tm JOIN teams t ON t.id = tm.team_id
       WHERE tm.organization_id = ${viewer.orgId} AND tm.team_id IN (${uuidList(teamIds)})
       ORDER BY tm.user_id, lower(t.name), t.id`);
    const candidates = members as { user_id: string; team_id: string }[];
    const eligible = await this.eligibleRescuers(
      viewer.orgId,
      candidates.map((row) => row.user_id),
    );
    const result = await this.accept(
      viewer.orgId,
      missionId,
      viewer.userId,
      candidates.filter((row) => eligible.has(row.user_id)).map((row) => ({ userId: row.user_id, viaTeamId: row.team_id })),
      ['pending'],
    );
    await this.audit.recordMission({ orgId: viewer.orgId, missionId, action: 'team_added', actorUserId: viewer.userId, detail: { teamIds, added: result.added } });
    return result;
  }

  /** RF-802: the team is no longer assigned; its members stay as they are (doc 06). A team not assigned to the mission is `NOT_FOUND`. */
  async removeTeam(principal: Principal, missionId: string, teamId: string): Promise<void> {
    const viewer = viewerOf(principal);
    await this.openMission(viewer.orgId, missionId);
    let removed: number;
    try {
      const result = await this.tx.execute(sql`DELETE FROM mission_team_assignments WHERE organization_id = ${viewer.orgId} AND mission_id = ${missionId} AND team_id = ${teamId}`);
      removed = result.rowCount ?? 0;
    } catch (error) {
      translateMissionWriteError(error);
    }
    if (removed === 0) throw new DomainError('NOT_FOUND');
    await this.audit.recordMission({ orgId: viewer.orgId, missionId, action: 'team_removed', actorUserId: viewer.userId, detail: { teamId } });
  }

  /** The mission, locked; a closed one admits no write (INV-11). */
  private async openMission(orgId: string, missionId: string): Promise<void> {
    const mission = await lockMission(this.tx, orgId, missionId);
    if (mission.status === 'closed') throw new DomainError('MISSION_CLOSED');
  }

  /** D-V7: who may enter a mission: active rescuers of the organization, account active and not anonymized, with a complete profile. */
  private async eligibleRescuers(orgId: string, userIds: readonly string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const { rows } = await this.tx.execute(sql`
      SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
        JOIN rescuer_profiles p ON p.user_id = m.user_id AND p.organization_id = m.organization_id AND p.status = 'complete'
       WHERE m.organization_id = ${orgId} AND m.role = 'rescuer' AND m.status = 'active' AND u.account_status = 'active' AND u.anonymized_at IS NULL
         AND m.user_id IN (${uuidList([...new Set(userIds)])})`);
    return new Set((rows as { user_id: string }[]).map((row) => row.user_id));
  }

  /** Makes each person Accepted: a new participation, or the existing one if it is in one of `convert`; anything else is already present. */
  private async accept(
    orgId: string,
    missionId: string,
    actorId: string,
    people: { userId: string; viaTeamId: string | null }[],
    convert: Status[],
  ): Promise<{ added: number; alreadyPresent: number }> {
    if (people.length === 0) return { added: 0, alreadyPresent: 0 };
    const { rows } = await this.tx.execute(sql`
      SELECT id, user_id, status::text AS status FROM participations
       WHERE organization_id = ${orgId} AND mission_id = ${missionId} AND user_id IN (${uuidList(people.map((p) => p.userId))}) FOR UPDATE`);
    const existing = new Map((rows as { id: string; user_id: string; status: Status }[]).map((row) => [row.user_id, row]));
    const now = this.clock.now().toISOString();
    let added = 0;
    let alreadyPresent = 0;
    try {
      for (const person of people) {
        const current = existing.get(person.userId);
        if (!current) {
          await this.tx.execute(sql`
            INSERT INTO participations (organization_id, mission_id, user_id, status, origin, via_team_id, decided_by, decided_at)
            VALUES (${orgId}, ${missionId}, ${person.userId}, 'accepted', ${person.viaTeamId ? 'team' : 'coordinator'}::participation_origin,
                    ${person.viaTeamId}::uuid, ${actorId}, ${now}::timestamptz)`);
          added++;
        } else if (convert.includes(current.status)) {
          await this.tx.execute(sql`UPDATE participations SET status = 'accepted', decided_by = ${actorId}::uuid, decided_at = ${now}::timestamptz WHERE id = ${current.id}`);
          added++;
        } else {
          alreadyPresent++;
        }
      }
    } catch (error) {
      translateMissionWriteError(error);
    }
    return { added, alreadyPresent };
  }
}
