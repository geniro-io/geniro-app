import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { EMPTY, from, type Observable, of, switchMap } from 'rxjs';

import { cameViaRemote } from '../../../auth/remote-marker';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { machineIdOf } from '../../machines/utils/machine-location';
import { chatRouteOf } from '../utils/chat-routes';
import { MachineCopiesService } from './machine-copies.service';
import {
  type ChatRequest,
  MachineForwardService,
} from './machine-forward.service';

/** Of an archive and its undoing: the card, the pin and the lessons are this Mac's. */
const OWN_QUERY = /\?.*$/;

/**
 * The one place where a request about a chat of another machine leaves for it:
 * after this Mac let the request in, before any of its services hears of it.
 */
@Injectable()
export class MachineChatsInterceptor implements NestInterceptor {
  constructor(
    private readonly runs: MachineRuns,
    private readonly forward: MachineForwardService,
    private readonly copies: MachineCopiesService,
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> | Promise<Observable<unknown>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const { runId } = (request.params ?? {}) as { runId?: string };
    const machineId = machineIdOf(
      (request.query as { location?: string } | undefined)?.location,
    );
    if (machineId === null && (runId === undefined || !this.runs.has(runId))) {
      return next.handle();
    }
    const route = chatRouteOf(
      context.getClass().name,
      context.getHandler().name,
    );
    if (machineId !== null) {
      return route === 'place'
        ? answered(this.forward.readAt(machineId, request.url), next)
        : next.handle();
    }
    if (runId === undefined) {
      return next.handle();
    }
    const asked: ChatRequest = {
      runId,
      method: request.method,
      path: request.url,
      body: request.body,
      guest: cameViaRemote(request.headers),
    };
    switch (route) {
      case 'read':
        return context.getHandler().name === 'exportChat'
          ? this.stream(asked, context.switchToHttp().getResponse(), next)
          : answered(this.forward.read(asked), next);
      case 'act':
        return from(this.forward.act(asked));
      case 'both':
        return this.both(asked, next);
      case 'files':
        return from(this.copies.bringFiles(runId)).pipe(
          switchMap(() => next.handle()),
        );
      default:
        return next.handle();
    }
  }

  private async both(
    asked: ChatRequest,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    // The user gave up on the machine: only what this Mac keeps goes.
    if (!(asked.method === 'DELETE' && /[?&]copy=only\b/.test(asked.path))) {
      await this.forward.file({
        ...asked,
        path: asked.path.replace(OWN_QUERY, ''),
      });
      if (asked.method !== 'DELETE') {
        await this.copies.catchUp(asked.runId, true);
      }
    }
    return next.handle();
  }

  private async stream(
    asked: ChatRequest,
    reply: FastifyReply,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const answer = await this.forward.stream(asked);
    if (answer === null) {
      return next.handle();
    }
    for (const name of ['content-type', 'content-disposition']) {
      const value = answer.headers[name];
      if (value !== undefined) {
        void reply.header(name, value);
      }
    }
    void reply.status(200).send(answer);
    return EMPTY;
  }
}

/** The machine's answer, or this Mac's own when there is none. */
function answered(
  asked: Promise<{ value: unknown } | null>,
  next: CallHandler,
): Observable<unknown> {
  return from(asked).pipe(
    switchMap((answer) => (answer === null ? next.handle() : of(answer.value))),
  );
}
