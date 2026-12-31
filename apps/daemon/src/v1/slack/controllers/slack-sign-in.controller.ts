import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';

import { sendSignInReturnPage } from '../../../utils/sign-in-return-page';
import { SlackSignInReturnQueryDto } from '../dto/slack.dto';
import { SlackCompanyService } from '../services/slack-company.service';

/**
 * Where the user's browser returns from Slack's page with Allow. Public (the
 * browser holds no token): the single-use `state` a signed-in request started
 * is the credential, and nothing else is answered here.
 */
@Controller('v1/slack/oauth')
@ApiExcludeController()
export class SlackSignInController {
  constructor(private readonly company: SlackCompanyService) {}

  @Get('callback')
  async callback(
    @Query() query: SlackSignInReturnQueryDto,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { ok, message } = await this.company.complete(query);
    sendSignInReturnPage(reply, {
      ok,
      title: ok ? 'Allowed' : 'Sign-in not finished',
      message,
    });
  }
}
