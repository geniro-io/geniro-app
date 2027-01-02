import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { ForbiddenException, UnauthorizedException } from '@packages/common';
import type { FastifyRequest } from 'fastify';

import type { AccessKey } from '../external-api.types';
import { ACCESS_KEY_HEADER, readAccessKey } from './access-key';

/** The key itself is checked by the gate in front of the daemon; this holds each action to the key's right. */
@Injectable()
export class AccessKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const { right } = accessKeyOf(request);
    if (right === 'read' && request.method !== 'GET') {
      throw new ForbiddenException(
        'READ_ONLY_KEY',
        'This access key may read chats, not run them',
      );
    }
    return true;
  }
}

export function accessKeyOf({ headers }: FastifyRequest): AccessKey {
  const key = readAccessKey(headers[ACCESS_KEY_HEADER]);
  if (key === null) {
    throw new UnauthorizedException(
      'UNAUTHORIZED',
      'The access key is missing or not valid',
    );
  }
  return key;
}
