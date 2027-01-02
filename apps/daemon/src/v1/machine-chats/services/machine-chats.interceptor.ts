import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { catchError, from, type Observable, of, switchMap } from 'rxjs';

import { cameViaRemote } from '../../../auth/remote-marker';
import { ArchiveLessonsRegistry } from '../../agents/services/archive-lessons.registry';
import { ARTIFACT_RESPONSE_HEADERS } from '../../agents/utils/artifact-page';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { machineIdOf } from '../../machines/utils/machine-location';
import { RemovedCopyDao } from '../dao/removed-copy.dao';
import { chatRouteOf } from '../utils/chat-routes';
import { MachineCodeService } from './machine-code.service';
import { MachineCopiesService } from './machine-copies.service';
import {
  type ChatRequest,
  MachineForwardService,
} from './machine-forward.service';

/** What an answer passed on as it comes keeps of its own headers; the rest this daemon says itself. */
const PASSED_ON = [
  'content-type',
  'content-disposition',
  'content-length',
  'content-range',
  'accept-ranges',
];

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
    private readonly code: MachineCodeService,
    private readonly removed: RemovedCopyDao,
    private readonly lessons: ArchiveLessonsRegistry,
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> | Promise<Observable<unknown>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const runId = runIdOf(request);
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
      if (route !== 'place') {
        return next.handle();
      }
      return request.method === 'GET'
        ? answered(this.forward.readAt(machineId, request.url), next)
        : this.forward
            .writeAt(machineId, {
              method: request.method,
              path: request.url,
              body: request.body,
              guest: cameViaRemote(request.headers),
            })
            .then((value) => of(value));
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
      case 'media':
        return this.media(
          asked,
          request,
          context.switchToHttp().getResponse(),
          next,
        );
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
    const isCopyOnly =
      asked.method === 'DELETE' && /[?&]copy=only\b/.test(asked.path);
    if (isCopyOnly) {
      const machineId = this.runs.machineOf(asked.runId);
      if (machineId !== null) {
        await this.removed.add(asked.runId, machineId);
      }
    } else {
      const { lessons } = Object.fromEntries(
        new URL(asked.path, 'http://here').searchParams,
      );
      // The copy says it is archived before this Mac's own archive runs.
      if (lessons === 'reflect' || lessons === 'skip') {
        this.lessons.expect(asked.runId, lessons);
      }
      try {
        await this.forward.file({
          ...asked,
          path: asked.path.replace(OWN_QUERY, ''),
        });
        if (asked.method !== 'DELETE') {
          await this.copies.catchUp(asked.runId, true);
        }
      } catch (error) {
        this.lessons.forget(asked.runId);
        throw error;
      }
    }
    if (asked.method === 'DELETE') {
      void this.code.forget(asked.runId);
    }
    return isCopyOnly
      ? next.handle().pipe(
          catchError(async (error: unknown) => {
            await this.removed.remove(asked.runId);
            throw error;
          }),
        )
      : next.handle();
  }

  private async media(
    asked: ChatRequest,
    request: FastifyRequest,
    reply: FastifyReply,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const { artifactId, file } = request.params as Record<string, string>;
    const path = `artifacts/${asked.runId}/${artifactId}/media/${file}`;
    if (await this.copies.holds(asked.runId, path)) {
      return next.handle();
    }
    void reply.headers(ARTIFACT_RESPONSE_HEADERS);
    return this.stream({ ...asked, range: request.headers.range }, reply, next);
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
    for (const name of PASSED_ON) {
      const value = answer.headers[name];
      if (value !== undefined) {
        void reply.header(name, value);
      }
    }
    void reply.status(answer.statusCode ?? 200).send(answer);
    return of(undefined);
  }
}

/** The chat a request is about: most name it in the address, a few beside other things. */
function runIdOf({ params, query, body }: FastifyRequest): string | undefined {
  for (const part of [params, query, body]) {
    const { runId } = (part ?? {}) as { runId?: unknown };
    if (typeof runId === 'string') {
      return runId;
    }
  }
  return undefined;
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
