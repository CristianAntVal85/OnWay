import { Inject, Injectable } from '@nestjs/common';
import type { ListMyMissionsQuery, OperationOutput } from '@onway/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditWriter } from '../audit/audit.writer.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import type { Principal } from '../common/operation.js';
import { DatabaseService, type Tx } from '../db/database.service.js';
import { pgErrorOf } from '../db/errors.js';
import { isoUtc, viewerOf } from './mission-support.js';

type MyMission = OperationOutput<'getMyMission'>;
type MyListItem = OperationOutput<'listMyMissions'>['items'][number];
type Participation = NonNullable<MyMission['myParticipation']>;
type Query = z.infer<typeof ListMyMissionsQuery>;

interface Row {
  id: string;
  name: string;
  description: string | null;
  status: 'active' | 'closed';
  lat: number;
  lon: number;
  elevation_m: number;
  target_label: string | null;
  target_country: string | null;
  target_source: MyMission['target']['source'];
  coordinator_name: string | null;
  coordinator_alias: string | null;
  validated_routes: number;
  participation_status: Participation['status'] | null;
  offered_at: string | null;
  decided_at: string | null;
}

// RN-16, INV-08: a rescuer sees active and closed missions of the organization, never a mission in planning. Row level
// security already hides those (`missions_select`); the filter on status and organization is the second defence (rule 1).
// The only personal thing here is the rescuer's own offer (RF-601); other people's participations are not readable for
// a rescuer. `coordinatorName` comes from `users`, which the policy `users_select` shows to the staff only: it is `null` for a rescuer (contract: string | null).
// What the rescuer sees of the responsible is the alias (Q-36, D-E3), read with `mission_coordinator_alias`, which only answers for missions they can see.
const SELECT = sql.raw(`
  m.id, m.name, m.description, m.status::text AS status,
  ST_Y(m.target) AS lat, ST_X(m.target) AS lon, ST_Z(m.target) AS elevation_m,
  m.target_label, m.target_country::text AS target_country, m.target_source::text AS target_source,
  cu.display_name AS coordinator_name, mission_coordinator_alias(m.id) AS coordinator_alias,
  (SELECT count(*)::int FROM mission_routes mr JOIN route_versions v ON v.id = mr.pinned_version_id
    WHERE mr.mission_id = m.id AND v.status = 'validated') AS validated_routes,
  pa.status::text AS participation_status, ${isoUtc('pa.offered_at')} AS offered_at, ${isoUtc('pa.decided_at')} AS decided_at`);

const target = (row: Row): MyMission['target'] => ({ lat: row.lat, lon: row.lon, elevationM: row.elevation_m, label: row.target_label, country: row.target_country, source: row.target_source });
const participation = (row: Row): MyMission['myParticipation'] =>
  row.participation_status === null ? null : { status: row.participation_status, offeredAt: row.offered_at, decidedAt: row.decided_at };

/** What the database says when it refuses an offer (`participations_guard`, the unique index of INV-12): the second defence behind the checks of the service. */
function translateOfferError(error: unknown): never {
  const failure = pgErrorOf(error);
  if (failure?.code === '23505') throw new DomainError('ALREADY_OFFERED');
  if (failure?.code === '23000') {
    if (failure.message.includes('INV-20')) throw new DomainError('PROFILE_INCOMPLETE', 'The profile must be complete to offer', { missing: [] });
    if (failure.message.includes('RN-15') || failure.message.includes('INV-11')) throw new DomainError('MISSION_NOT_ACTIVE');
  }
  throw error;
}

@Injectable()
export class MyMissionsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditWriter) private readonly audit: AuditWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private get tx(): Tx {
    return this.database.current();
  }

  /** RF-601: active missions first, then closed, newest activation first. */
  async list(principal: Principal, query: Query): Promise<OperationOutput<'listMyMissions'>> {
    const viewer = viewerOf(principal);
    const filters: SQL[] = [sql`m.organization_id = ${viewer.orgId}`, query.status ? sql`m.status = ${query.status}::mission_status` : sql`m.status IN ('active', 'closed')`];
    if (query.q) filters.push(sql`m.name ILIKE ${`%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
    const where = sql.join(filters, sql` AND `);

    const [count] = (await this.tx.execute(sql`SELECT count(*)::int AS total FROM missions m WHERE ${where}`)).rows as { total: number }[];
    const { rows } = await this.tx.execute(sql`
      SELECT ${SELECT} FROM missions m
        LEFT JOIN users cu ON cu.id = m.coordinator_id
        LEFT JOIN participations pa ON pa.mission_id = m.id AND pa.user_id = ${viewer.userId}
       WHERE ${where}
       ORDER BY (m.status = 'closed'), m.activated_at DESC, m.id LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`);
    const items = (rows as unknown as Row[]).map((row): MyListItem => ({
      id: row.id,
      name: row.name,
      status: row.status,
      target: target(row),
      coordinatorName: row.coordinator_name,
      coordinatorAlias: row.coordinator_alias,
      validatedRoutes: row.validated_routes,
      myParticipation: participation(row),
    }));
    return { items, page: query.page, pageSize: query.pageSize, total: count?.total ?? 0 };
  }

  /** RF-602 without routes: a mission in planning, or of another organization, is `NOT_FOUND` (doc 06 §4.3). */
  async get(principal: Principal, missionId: string): Promise<OperationOutput<'getMyMission'>> {
    const viewer = viewerOf(principal);
    const { rows } = await this.tx.execute(sql`
      SELECT ${SELECT} FROM missions m
        LEFT JOIN users cu ON cu.id = m.coordinator_id
        LEFT JOIN participations pa ON pa.mission_id = m.id AND pa.user_id = ${viewer.userId}
       WHERE m.id = ${missionId} AND m.organization_id = ${viewer.orgId} AND m.status IN ('active', 'closed')`);
    const row = (rows as unknown as Row[])[0];
    if (!row) throw new DomainError('NOT_FOUND');

    const points = (
      await this.tx.execute(sql`
        SELECT p.id, p.kind::text AS kind, p.name, p.note, ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon, ST_Z(p.geom) AS elevation_m, p."position" AS position
          FROM mission_points p WHERE p.mission_id = ${missionId} AND p.organization_id = ${viewer.orgId}
         ORDER BY p.kind, p."position", p.created_at, p.id`)
    ).rows as { id: string; kind: MyMission['points'][number]['kind']; name: string; note: string | null; lat: number; lon: number; elevation_m: number; position: number }[];

    const [profile] = (await this.tx.execute(sql`SELECT (status = 'complete') AS complete FROM rescuer_profiles WHERE user_id = ${viewer.userId} AND organization_id = ${viewer.orgId} LIMIT 1`))
      .rows as { complete: boolean }[];
    const profileComplete = profile?.complete === true;

    const mine = participation(row);
    const status = mine?.status ?? null;
    // Doc 03 §5: a rescuer withdraws only while Pending; after a rejection only the coordinator reconsiders, after withdrawing they may offer again.
    const offerBlockedReason: MyMission['offerBlockedReason'] =
      row.status !== 'active' ? 'mission_not_active' : status !== null && status !== 'withdrawn' ? 'already_offered' : !profileComplete ? 'profile_incomplete' : null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      status: row.status,
      target: target(row),
      coordinatorName: row.coordinator_name,
      coordinatorAlias: row.coordinator_alias,
      points: points.map((p) => ({ id: p.id, kind: p.kind, name: p.name, note: p.note, lat: p.lat, lon: p.lon, elevationM: p.elevation_m, position: p.position })),
      myParticipation: mine,
      canOffer: offerBlockedReason === null,
      canWithdraw: row.status === 'active' && status === 'pending',
      offerBlockedReason,
    };
  }

  /**
   * RF-605, INV-09, INV-20, S-01: the rescuer offers themselves (the person comes from the session, never from the request). Only in an
   * active mission and with the profile complete; after withdrawing they may offer again, after any other answer they may not
   * (`ALREADY_OFFERED`: only the coordinator reconsiders). The mission is not locked (the rescuer may not `FOR UPDATE` it): the unique
   * index (INV-12) and the guard settle a race.
   */
  async offer(principal: Principal, missionId: string): Promise<OperationOutput<'offerToMission'>> {
    const viewer = viewerOf(principal);
    await this.activeMission(viewer.orgId, missionId);
    await this.assertProfileComplete(viewer.orgId, viewer.userId);

    const mine = await this.ownParticipation(viewer.orgId, missionId, viewer.userId);
    if (mine && mine.status !== 'withdrawn') throw new DomainError('ALREADY_OFFERED');
    const now = this.clock.now().toISOString();
    try {
      if (mine) {
        await this.tx.execute(sql`
          UPDATE participations SET status = 'pending', offered_at = ${now}::timestamptz, decided_by = NULL, decided_at = NULL
           WHERE id = ${mine.id} AND user_id = ${viewer.userId} AND status = 'withdrawn'`);
      } else {
        await this.tx.execute(sql`
          INSERT INTO participations (organization_id, mission_id, user_id, status, origin, offered_at)
          VALUES (${viewer.orgId}, ${missionId}, ${viewer.userId}, 'pending', 'volunteer', ${now}::timestamptz)`);
      }
    } catch (error) {
      translateOfferError(error);
    }
    await this.audit.recordMission({ orgId: viewer.orgId, missionId, action: 'participation_offered', actorUserId: viewer.userId });
    return this.myParticipation(viewer.orgId, missionId, viewer.userId);
  }

  /** RF-605: the rescuer withdraws a Pending offer while the mission is active. Accepted or rejected, it is the coordinator's (`INVALID_STATE_TRANSITION`). */
  async withdraw(principal: Principal, missionId: string): Promise<OperationOutput<'withdrawOffer'>> {
    const viewer = viewerOf(principal);
    await this.activeMission(viewer.orgId, missionId);
    const mine = await this.ownParticipation(viewer.orgId, missionId, viewer.userId);
    if (!mine) throw new DomainError('NOT_FOUND');
    if (mine.status !== 'pending') throw new DomainError('INVALID_STATE_TRANSITION', `An offer that is ${mine.status} cannot be withdrawn`);
    let changed = 0;
    try {
      const result = await this.tx.execute(sql`UPDATE participations SET status = 'withdrawn' WHERE id = ${mine.id} AND user_id = ${viewer.userId} AND status = 'pending'`);
      changed = result.rowCount ?? 0;
    } catch (error) {
      translateOfferError(error);
    }
    // The coordinator decided between the read and the UPDATE (the rescuer cannot lock the row): nothing was withdrawn, nothing is recorded.
    if (changed === 0) throw new DomainError('INVALID_STATE_TRANSITION', 'The offer was decided while withdrawing it');
    await this.audit.recordMission({ orgId: viewer.orgId, missionId, action: 'participation_withdrawn', actorUserId: viewer.userId });
    return this.myParticipation(viewer.orgId, missionId, viewer.userId);
  }

  /** RN-20, INV-20: `PROFILE_INCOMPLETE` says what is missing, as `getMyProfile.missingFields` does (each block read from its own table, INV-32). */
  private async assertProfileComplete(orgId: string, userId: string): Promise<void> {
    const [profile] = (
      await this.tx.execute(sql`
        SELECT (p.status = 'complete') AS complete,
               EXISTS (SELECT 1 FROM rescuer_contact c WHERE c.profile_id = p.id) AS has_phone,
               EXISTS (SELECT 1 FROM rescuer_sensitive s WHERE s.profile_id = p.id) AS has_sensitive
          FROM rescuer_profiles p WHERE p.user_id = ${userId} AND p.organization_id = ${orgId} LIMIT 1`)
    ).rows as { complete: boolean; has_phone: boolean; has_sensitive: boolean }[];
    if (profile?.complete === true) return;
    const missing: ('phone' | 'document' | 'address')[] = [];
    if (!profile?.has_phone) missing.push('phone');
    if (!profile?.has_sensitive) missing.push('document', 'address');
    throw new DomainError('PROFILE_INCOMPLETE', 'The profile must be complete to offer', { missing });
  }

  /** A mission the rescuer can see (RLS hides the ones in planning: `NOT_FOUND`), and only active ones take offers (`MISSION_NOT_ACTIVE`). */
  private async activeMission(orgId: string, missionId: string): Promise<void> {
    const [mission] = (await this.tx.execute(sql`SELECT status::text AS status FROM missions WHERE id = ${missionId} AND organization_id = ${orgId} AND status IN ('active', 'closed')`)).rows as {
      status: string;
    }[];
    if (!mission) throw new DomainError('NOT_FOUND');
    if (mission.status !== 'active') throw new DomainError('MISSION_NOT_ACTIVE');
  }

  private async ownParticipation(orgId: string, missionId: string, userId: string): Promise<{ id: string; status: Participation['status'] } | undefined> {
    const { rows } = await this.tx.execute(sql`SELECT id, status::text AS status FROM participations WHERE mission_id = ${missionId} AND organization_id = ${orgId} AND user_id = ${userId}`);
    return (rows as { id: string; status: Participation['status'] }[])[0];
  }

  private async myParticipation(orgId: string, missionId: string, userId: string): Promise<Participation> {
    const { rows } = await this.tx.execute(sql`
      SELECT status::text AS status, ${sql.raw(isoUtc('offered_at'))} AS offered_at, ${sql.raw(isoUtc('decided_at'))} AS decided_at
        FROM participations WHERE mission_id = ${missionId} AND organization_id = ${orgId} AND user_id = ${userId}`);
    const row = (rows as { status: Participation['status']; offered_at: string | null; decided_at: string | null }[])[0]!;
    return { status: row.status, offeredAt: row.offered_at, decidedAt: row.decided_at };
  }
}
