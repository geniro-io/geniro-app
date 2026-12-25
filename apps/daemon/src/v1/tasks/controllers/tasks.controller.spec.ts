import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import type { LocalFileService } from '../../agents/services/local-file.service';
import { startTaskRunSchema } from '../dto/task-run.dto';
import type { TaskImageService } from '../services/task-image.service';
import type { TaskQueueService } from '../services/task-queue.service';
import type { TasksService } from '../services/tasks.service';
import { TasksController } from './tasks.controller';

function guardsOf(method: keyof TasksController): unknown[] {
  return (Reflect.getMetadata(
    GUARDS_METADATA,
    TasksController.prototype[method],
  ) ?? []) as unknown[];
}

function requestWith(headers: Record<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

function passesStartRunGuards(headers: Record<string, string>): boolean {
  return guardsOf('startRun').every((guard) =>
    new (guard as new () => DesktopOnlyGuard)().canActivate(
      requestWith(headers),
    ),
  );
}

describe('TasksController', () => {
  describe("starting a card's run", () => {
    it('is desktop only: only Electron main starts one', () => {
      expect(guardsOf('startRun')).toContain(DesktopOnlyGuard);
    });

    it('refuses a paired device with 403 DESKTOP_ONLY', () => {
      let refusal: unknown = null;
      try {
        passesStartRunGuards({ [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE });
      } catch (error) {
        refusal = error;
      }

      expect(refusal).toBeInstanceOf(ForbiddenException);
      expect(refusal).toMatchObject({
        statusCode: 403,
        errorCode: 'DESKTOP_ONLY',
      });
    });

    it('lets a start from the Mac through', () => {
      expect(passesStartRunGuards({})).toBe(true);
    });

    it('takes no folder from the request: a cwd in the body never reaches the start', () => {
      const parsed = startTaskRunSchema.parse({
        cwd: '/Users/someone/elsewhere',
        branch: 'geniro/task-1',
        from: 'todo',
      });

      expect(parsed).toEqual({ branch: 'geniro/task-1', from: 'todo' });
    });
  });

  describe('reporting why the autopilot started no run', () => {
    it.each([
      ['start', 'holds'],
      ['worktree', 'records'],
      ['checkout', 'records'],
    ] as const)('a %s failure is what the daemon %s', async (cause, does) => {
      const card = { id: 'task-1', projectId: 'p1' };
      const get = vi.fn(() => Promise.resolve(card));
      const recordPrepareFailure = vi.fn(() => Promise.resolve(card));
      const holdRefusedStart = vi.fn(() => Promise.resolve());
      const controller = new TasksController(
        { get, recordPrepareFailure } as unknown as TasksService,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never,
        { holdRefusedStart } as unknown as TaskQueueService,
      );

      await controller.reportPrepareFailure('task-1', { reason: 'no', cause });

      expect(holdRefusedStart.mock.calls).toEqual(
        does === 'holds' ? [[card, 'no']] : [],
      );
      expect(recordPrepareFailure.mock.calls).toEqual(
        does === 'holds' ? [] : [['task-1', 'no', cause]],
      );
    });
  });

  describe("reading a card's picture", () => {
    it('goes through the confined card reader', async () => {
      const answer = {
        path: '/tmp/shot.png',
        mediaType: 'image/png',
        data: '',
      };
      const read = vi.fn(() => Promise.resolve(answer));
      const controller = new TasksController(
        null as never,
        null as never,
        null as never,
        { read } as unknown as TaskImageService,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never,
      );

      await expect(
        controller.readImage('task-1', { path: '/tmp/shot.png' }),
      ).resolves.toBe(answer);
      expect(read).toHaveBeenCalledWith('task-1', '/tmp/shot.png');
    });
  });

  describe("reading a file a card's report links", () => {
    it("judges it against the card's own folders, under the card's own scope", async () => {
      const rootsOf = vi.fn(() => Promise.resolve(['/cards/task-1', '/repo']));
      const read = vi.fn(() => ({ state: 'text' }));
      const controller = new TasksController(
        null as never,
        null as never,
        null as never,
        { rootsOf } as unknown as TaskImageService,
        null as never,
        null as never,
        null as never,
        { read } as unknown as LocalFileService,
        null as never,
        null as never,
      );

      await controller.readFile('task-1', {
        path: '/repo/report.md',
        confirm: 'tok',
        head: true,
      });

      expect(rootsOf).toHaveBeenCalledWith('task-1');
      expect(read).toHaveBeenCalledWith(
        'task:task-1',
        '/repo/report.md',
        ['/cards/task-1', '/repo'],
        { confirm: 'tok', head: true },
      );
    });
  });
});
