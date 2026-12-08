import { Controller, Inject, Req } from '@nestjs/common';
import type { OperationOutput, PageQuery } from '@onway/contracts';
import { Input, Operation, type OnwayRequest, type OperationInput } from '../common/operation.js';
import { DatabaseService } from '../db/database.service.js';
import { PrivacyService } from './privacy.service.js';

type Page = PageQuery;

/** «Mis datos y privacidad» of the rescuer (H6-privacidad, doc 02 §3.9). */
@Controller()
export class PrivacyController {
  constructor(
    @Inject(PrivacyService) private readonly privacy: PrivacyService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  @Operation('listMyHistory')
  listMyHistory(@Input() input: OperationInput, @Req() request: OnwayRequest): Promise<OperationOutput<'listMyHistory'>> {
    return this.privacy.history(this.database.current(), request.principal!, input.query as Page);
  }

  @Operation('listMyAccessLog')
  listMyAccessLog(@Input() input: OperationInput, @Req() request: OnwayRequest): Promise<OperationOutput<'listMyAccessLog'>> {
    return this.privacy.accessLog(this.database.current(), request.principal!, input.query as Page);
  }
}
