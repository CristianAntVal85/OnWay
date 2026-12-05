import { Controller, Inject, Req, Res } from '@nestjs/common';
import type { AddMissionTeamsRequest, AddParticipantsRequest, BulkParticipationRequest, ListParticipationsQuery, OperationOutput } from '@onway/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { Input, Operation, type OnwayRequest, type OperationInput } from '../common/operation.js';
import { ParticipationReadsService } from './participation-reads.service.js';
import { ParticipationWritesService } from './participation-writes.service.js';

type MissionParams = { missionId: string };
type ParticipationParams = MissionParams & { participationId: string };

/**
 * Volunteers and participants of a mission (H6-voluntariado, RF-802 to RF-804, RF-208). Reading for the staff; writing for the coordinator
 * (registry roles, rule 2). The answers carry people, so they are not cached.
 */
@Controller()
export class ParticipationsController {
  constructor(
    @Inject(ParticipationReadsService) private readonly reads: ParticipationReadsService,
    @Inject(ParticipationWritesService) private readonly writes: ParticipationWritesService,
  ) {}

  @Operation('listParticipations')
  list(@Input() input: OperationInput, @Req() request: OnwayRequest, @Res({ passthrough: true }) response: Response): Promise<OperationOutput<'listParticipations'>> {
    response.setHeader('Cache-Control', 'no-store');
    return this.reads.list(request.principal!, (input.params as MissionParams).missionId, input.query as z.infer<typeof ListParticipationsQuery>);
  }

  @Operation('getParticipationCard')
  card(@Input() input: OperationInput, @Req() request: OnwayRequest, @Res({ passthrough: true }) response: Response): Promise<OperationOutput<'getParticipationCard'>> {
    response.setHeader('Cache-Control', 'no-store');
    const { missionId, participationId } = input.params as ParticipationParams;
    return this.reads.card(request.principal!, missionId, participationId);
  }

  @Operation('listAttendanceCandidates')
  attendanceCandidates(@Input() input: OperationInput, @Req() request: OnwayRequest, @Res({ passthrough: true }) response: Response): Promise<OperationOutput<'listAttendanceCandidates'>> {
    response.setHeader('Cache-Control', 'no-store');
    return this.reads.attendanceCandidates(request.principal!, (input.params as MissionParams).missionId);
  }

  @Operation('bulkParticipations')
  bulk(@Input() input: OperationInput, @Req() request: OnwayRequest): Promise<OperationOutput<'bulkParticipations'>> {
    return this.writes.bulk(request.principal!, (input.params as MissionParams).missionId, input.body as z.infer<typeof BulkParticipationRequest>);
  }

  @Operation('addParticipants')
  addParticipants(@Input() input: OperationInput, @Req() request: OnwayRequest): Promise<OperationOutput<'addParticipants'>> {
    return this.writes.addParticipants(request.principal!, (input.params as MissionParams).missionId, input.body as z.infer<typeof AddParticipantsRequest>);
  }

  @Operation('addMissionTeams')
  addTeams(@Input() input: OperationInput, @Req() request: OnwayRequest): Promise<OperationOutput<'addMissionTeams'>> {
    return this.writes.addTeams(request.principal!, (input.params as MissionParams).missionId, input.body as z.infer<typeof AddMissionTeamsRequest>);
  }

  @Operation('removeMissionTeam')
  async removeTeam(@Input() input: OperationInput, @Req() request: OnwayRequest): Promise<void> {
    const { missionId, teamId } = input.params as MissionParams & { teamId: string };
    await this.writes.removeTeam(request.principal!, missionId, teamId);
  }
}
