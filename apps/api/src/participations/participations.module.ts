import { Module } from '@nestjs/common';
import { ParticipationReadsService } from './participation-reads.service.js';
import { ParticipationsController } from './participations.controller.js';

/** Volunteers and participants of a mission (H6-voluntariado). The audit writer, the clock and the database are global. */
@Module({ controllers: [ParticipationsController], providers: [ParticipationReadsService] })
export class ParticipationsModule {}
