import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';

import { ARTIFACT_RESPONSE_HEADERS } from '../../agents/utils/artifact-page';
import { PluginPagesService } from '../services/plugin-pages.service';

/**
 * The document a plugin's page is framed from. Out of the OpenAPI document and
 * outside the bearer gate (`PUBLIC_PREFIXES` in `auth/token.guard.ts`), as a
 * published page is: a frame's request carries no header, so a 256-bit key in the
 * address is the gate, and every failure is one 404. It holds no data.
 *
 * TWIN: `apps/ui/src/shared/plugin-page-address.ts` is the shape main's frame
 * guard and the LAN gateway let through.
 */
@ApiExcludeController()
@Controller('v1/plugin-pages')
export class PluginPagesController {
  constructor(private readonly pages: PluginPagesService) {}

  @Get(':id')
  async page(
    @Param('id') id: string,
    @Query('key') key: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const built = await this.pages.document(id, key ?? '');
    if (built === null) {
      await reply.code(404).type('text/plain; charset=utf-8').send('not found');
      return;
    }
    // On `raw`: helmet is Express middleware here, so Fastify cannot clear it.
    reply.raw.removeHeader('X-Frame-Options');
    await reply
      .code(200)
      .headers(ARTIFACT_RESPONSE_HEADERS)
      .header('content-type', 'text/html; charset=utf-8')
      .header('content-security-policy', built.csp)
      .send(built.html);
  }
}
