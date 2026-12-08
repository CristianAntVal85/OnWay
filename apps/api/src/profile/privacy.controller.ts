import { Controller, Inject, Req, Res, type StreamableFile } from '@nestjs/common';
import type { OperationOutput, PageQuery } from '@onway/contracts';
import type { Response } from 'express';
import { download } from '../common/download.js';
import { clearedSessionCookie } from '../identity/cookies.js';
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

  /** The holder's own data, complete (D-P3): never kept by a browser or a proxy. */
  @Operation('exportMyData')
  async exportMyData(@Req() request: OnwayRequest, @Res({ passthrough: true }) response: Response): Promise<StreamableFile> {
    const data = await this.privacy.exportData(this.database.current(), request.principal!);
    response.setHeader('Cache-Control', 'no-store');
    return download(response, { content: JSON.stringify(data, null, 2), contentType: 'application/json; charset=utf-8', fileName: 'onway-mis-datos.json' });
  }

  /** Irreversible (RF-812): the sessions are gone in the database, and the answer drops the cookie too. */
  @Operation('deleteMyData')
  async deleteMyData(@Input() input: OperationInput, @Req() request: OnwayRequest, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.privacy.deleteData(this.database.current(), request.principal!, (input.body as { password: string }).password);
    response.setHeader('Set-Cookie', clearedSessionCookie());
    response.setHeader('Cache-Control', 'no-store');
  }
}
