import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { ForbiddenException } from '@packages/common';
import type { FastifyRequest } from 'fastify';

import { HOST_NOUN } from '../utils/host-noun';
import { cameViaRemote } from './remote-marker';

/**
 * Refuses a request the LAN gateway proxied from a paired device — for routes
 * that act with the Mac user's own logins or settings (a CLI's sign-in, the
 * settings Electron main pushes), which a phone on the same network must not be
 * able to trigger. Applied per controller or per route, on top of the global
 * launch-token guard.
 */
@Injectable()
export class DesktopOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (cameViaRemote(request.headers)) {
      throw new ForbiddenException(
        'DESKTOP_ONLY',
        `this is only available on the ${HOST_NOUN}, not from a paired device`,
      );
    }
    return true;
  }
}
