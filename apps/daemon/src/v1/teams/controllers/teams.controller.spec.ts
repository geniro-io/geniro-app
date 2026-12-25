import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import type { RunDao } from '../../agents/dao/run.dao';
import { AvatarStoreService } from '../services/avatar-store.service';
import { MAX_AVATAR_BYTES } from '../teams.types';
import { TeamsController } from './teams.controller';

describe('who may name a file of the Mac for a team', () => {
  function passes(
    route: 'import' | 'export' | 'create',
    headers: Record<string, string>,
  ): boolean {
    const guards = (Reflect.getMetadata(
      GUARDS_METADATA,
      TeamsController.prototype[route],
    ) ?? []) as (new () => {
      canActivate: (context: ExecutionContext) => boolean;
    })[];
    const context = {
      switchToHttp: () => ({ getRequest: () => ({ headers }) }),
    } as unknown as ExecutionContext;
    return guards.every((guard) => new guard().canActivate(context));
  }

  const PAIRED = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };

  it.each(['import', 'export'] as const)(
    'refuses %s from a paired device and lets the Mac through',
    (route) => {
      expect(() => passes(route, PAIRED)).toThrow(
        expect.objectContaining({ statusCode: 403, errorCode: 'DESKTOP_ONLY' }),
      );
      expect(passes(route, {})).toBe(true);
    },
  );

  it('still lets a paired device create a team, which names no file', () => {
    expect(passes('create', PAIRED)).toBe(true);
  });
});

describe('DELETE /v1/teams/:slug', () => {
  it.each([
    [{}, false],
    [{ keepCopy: 'false' }, false],
    [{ keepCopy: 'true' }, true],
  ] as const)(
    'with %o keeps a copy of the file: %s',
    async (query, keepCopy) => {
      const teamChats = { deleteTeam: vi.fn(async () => []) };
      const controller = Object.create(
        TeamsController.prototype,
      ) as TeamsController;
      Object.assign(controller, { teamChats });

      await controller.delete('night-shift', query);

      expect(teamChats.deleteTeam).toHaveBeenCalledWith(
        'night-shift',
        'keep',
        'global',
        { keepCopy },
      );
    },
  );
});

describe('POST /v1/teams/runs/:runId/actions/:seq/press|dismiss', () => {
  function actionController() {
    const actions = {
      press: vi.fn(async () => ({ outcome: {} })),
      dismiss: vi.fn(async () => ({ outcome: {} })),
    };
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { actions });
    return { controller, actions };
  }

  it('records a press through the gateway as remote, and one without the stamp as desktop', async () => {
    const { controller, actions } = actionController();

    await controller.pressAction(
      'run-w',
      4,
      { clientMessageId: 'c1' },
      { 'x-geniro-via': 'remote' },
    );
    await controller.pressAction('run-w', 4, { clientMessageId: 'c2' }, {});

    expect(actions.press.mock.calls).toEqual([
      ['run-w', 4, 'c1', 'remote'],
      ['run-w', 4, 'c2', 'desktop'],
    ]);
  });

  it('records a dismissal through the gateway as remote', async () => {
    const { controller, actions } = actionController();

    await controller.dismissAction('run-w', 4, { 'x-geniro-via': 'remote' });

    expect(actions.dismiss).toHaveBeenCalledWith('run-w', 4, 'remote');
  });
});

describe('PUT /v1/teams/runs/:runId/members/:memberId/pool-member', () => {
  it('hands the run, the member and the picked pool member to the executor and answers what it did', async () => {
    const executor = {
      setOwnPoolMember: vi.fn(async () => ({
        member: 2,
        applied: 'next_turn' as const,
      })),
    };
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { executor });

    await expect(
      controller.setPoolMember('run-w', 'lead', { member: 2 }),
    ).resolves.toEqual({ member: 2, applied: 'next_turn' });
    expect(executor.setOwnPoolMember).toHaveBeenCalledWith('run-w', 'lead', 2);
  });
});

describe('POST /v1/teams/runs/:runId/nodes/:memberId/calls/:callId/resume|stop', () => {
  it('settles the named call the way each route says', async () => {
    const executor = { settleStalledCall: vi.fn(async () => undefined) };
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { executor });

    await expect(
      controller.resumeStalledCall('run-w', 'builder', 'call-3'),
    ).resolves.toEqual({ callId: 'call-3' });
    await expect(
      controller.stopStalledCall('run-w', 'builder', 'call-3'),
    ).resolves.toEqual({ callId: 'call-3' });
    expect(executor.settleStalledCall.mock.calls).toEqual([
      ['run-w', 'builder', 'call-3', 'resume'],
      ['run-w', 'builder', 'call-3', 'stop'],
    ]);
  });
});

describe('POST /v1/teams/runs/:runId/stages', () => {
  it('records a move through the gateway as remote, and one without the stamp as desktop', async () => {
    const stageWakes = {
      userMove: vi.fn(async (..._args: unknown[]) => ({})),
    };
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { stageWakes });
    const dto = {
      action: 'complete' as const,
      stage: 'build',
      text: 'built',
      expectedRev: 3,
    };

    await controller.moveStage('run-w', dto, { 'x-geniro-via': 'remote' });
    await controller.moveStage('run-w', dto, {});

    const via = stageWakes.userMove.mock.calls.map((call) => call[2]);
    expect(via).toEqual(['remote', 'desktop']);
  });
});

describe('team avatar routes', () => {
  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('a tiny picture body'),
  ]);
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(
      roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
    );
  });

  async function avatarController() {
    const root = await mkdtemp(join(tmpdir(), 'geniro-avatar-routes-'));
    roots.push(root);
    const avatars = new AvatarStoreService({} as RunDao, {
      root: join(root, 'avatars'),
      teamsDir: join(root, 'teams'),
    });
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { avatars });
    return { controller, root, avatars };
  }

  it('refuses a non-image by bytes and a file over 1 MB', async () => {
    const { controller, root } = await avatarController();

    await expect(
      controller.uploadAvatar({
        data: Buffer.from('<svg/>').toString('base64'),
      }),
    ).rejects.toMatchObject({ code: 'AVATAR_NOT_AN_IMAGE' });
    const avif = Buffer.concat([
      Buffer.from([0, 0, 0, 0x1c]),
      Buffer.from('ftypavif'),
    ]);
    await expect(
      controller.uploadAvatar({ data: avif.toString('base64') }),
    ).rejects.toMatchObject({ code: 'AVATAR_NOT_AN_IMAGE' });
    const oversize = Buffer.concat([PNG, Buffer.alloc(MAX_AVATAR_BYTES)]);
    await expect(
      controller.uploadAvatar({ data: oversize.toString('base64') }),
    ).rejects.toMatchObject({ code: 'AVATAR_TOO_LARGE' });

    await expect(readdir(join(root, 'avatars'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('files an upload as the crop of the proposed picture it names', async () => {
    const { controller, avatars } = await avatarController();
    const proposed = `${'a'.repeat(64)}.jpg`;

    const { id } = await controller.uploadAvatar({
      data: PNG.toString('base64'),
      cropOf: proposed,
    });

    expect(await avatars.cropOf(proposed)).toBe(id);
  });

  it('returns a data URI for a stored avatar', async () => {
    const { controller } = await avatarController();

    const { id } = await controller.uploadAvatar({
      data: PNG.toString('base64'),
    });

    expect(id).toMatch(/^[0-9a-f]{64}\.png$/);
    expect(await controller.getAvatar(id)).toEqual({
      dataUri: `data:image/png;base64,${PNG.toString('base64')}`,
    });
    await expect(controller.getAvatar('missing.png')).rejects.toMatchObject({
      code: 'AVATAR_NOT_FOUND',
    });
  });
});

describe('POST /v1/teams/runs/:runId/messages', () => {
  it('hands the press trace and the queue’s wait for a sign-in to the executor, behind no stored text or review', async () => {
    const executor = { sendMessage: vi.fn(async () => ({ id: 'item-1' })) };
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { executor });
    const pressTrace = {
      pressedAt: '2026-12-12T10:00:00.000+00:00',
      decision: 'queue' as const,
      rule: 'run-busy' as const,
      drainKicked: true,
    };

    await controller.sendMessage('run-w', {
      text: 'hello',
      clientMessageId: 'cm-1',
      pressTrace,
      waitForAnswer: true,
      resends: ['d-1'],
    });

    expect(executor.sendMessage).toHaveBeenCalledWith(
      'run-w',
      'hello',
      undefined,
      'cm-1',
      undefined,
      undefined,
      undefined,
      pressTrace,
      true,
      ['d-1'],
    );
  });

  it('hands a message to a call the "not sent" message it sends again, behind no stored text', async () => {
    const executor = { sendCallMessage: vi.fn(async () => ({ id: 'item-1' })) };
    const controller = Object.create(
      TeamsController.prototype,
    ) as TeamsController;
    Object.assign(controller, { executor });

    await controller.sendCallMessage('run-w', 'poet', 'call-1', {
      text: 'hello',
      clientMessageId: 'cm-1',
      resends: ['d-1'],
    });

    expect(executor.sendCallMessage).toHaveBeenCalledWith(
      'run-w',
      'poet',
      'call-1',
      'hello',
      undefined,
      'cm-1',
      undefined,
      ['d-1'],
    );
  });
});
