import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ForbiddenException } from '@packages/common';
import type { FastifyRequest } from 'fastify';

import { cameViaRemote } from './remote-marker';
import { MAIN_TOKEN } from './runtime';
import { safeEqual } from './safe-equal';

/** TWIN: `MAIN_TOKEN_HEADER` in `apps/ui/src/main/machines/own-server/keyring.ts`. */
export const MAIN_TOKEN_HEADER = 'x-geniro-main';

/**
 * Refuses everybody but the process that supervises this daemon, for routes
 * whose misuse reaches past this computer. A window holds the launch token, so
 * that alone opens nothing here; a paired device is refused whatever it sends.
 */
@Injectable()
export class MainOnlyGuard implements CanActivate {
  constructor(@Inject(MAIN_TOKEN) private readonly mainToken: string) {}

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context.switchToHttp().getRequest<FastifyRequest>();
    const shown = headers[MAIN_TOKEN_HEADER];
    if (
      cameViaRemote(headers) ||
      typeof shown !== 'string' ||
      !safeEqual(shown, this.mainToken)
    ) {
      throw new ForbiddenException(
        'MAIN_ONLY',
        'only Geniro itself may ask for this, not one of its windows',
      );
    }
    return true;
  }
}
