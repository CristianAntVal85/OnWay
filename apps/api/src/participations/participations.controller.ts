import { Controller, Inject, Req, Res } from '@nestjs/common';
import type { ListParticipationsQuery, OperationOutput } from '@onway/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { Input, Operation, type OnwayRequest, type OperationInput } from '../common/operation.js';
import { ParticipationReadsService } from './participation-reads.service.js';

type MissionParams = { missionId: string };
type ParticipationParams = MissionParams & { participationId: string };

/**
 * Volunteers and participants of a mission (H6-voluntariado, RF-802 to RF-804, RF-208). Reading for the staff; writing for the coordinator
 * (registry roles, rule 2). The answers carry people, so they are not cached.
 */
@Controller()
export class ParticipationsController {
  constructor(@Inject(ParticipationReadsService) private readonly reads: ParticipationReadsService) {}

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
}
