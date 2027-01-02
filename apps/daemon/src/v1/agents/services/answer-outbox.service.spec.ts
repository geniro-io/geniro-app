import type { EntityManager } from '@mikro-orm/sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunDao } from '../dao/run.dao';
import { AnswerOutbox } from './answer-outbox.service';
import type { AttachmentStoreService } from './attachment-store.service';
import type { ProfileIdentityService } from './profile-identity.service';
import type { RunNoticeWriter } from './run-notice.writer';

interface Row {
  id: string;
  undeliveredAnswers: string | null;
}

describe('AnswerOutbox', () => {
  const em = { fork: () => em } as unknown as EntityManager;
  let rows: Map<string, Row>;
  let runDao: RunDao;
  const notSent = vi.fn(async () => undefined);
  const notices = { notSent } as unknown as RunNoticeWriter;
  const attachments = {
    save: (_runId: string, mediaType: string, data: string) => ({
      id: `${data}.png`,
      mediaType,
    }),
  } as unknown as AttachmentStoreService;

  beforeEach(() => {
    notSent.mockClear();
    rows = new Map(
      ['run-1', 'run-2'].map((id) => [id, { id, undeliveredAnswers: null }]),
    );
    runDao = {
      setUndeliveredAnswers: async (id: string, value: string | null) => {
        rows.get(id)!.undeliveredAnswers = value;
      },
      listRunsWithUndeliveredAnswers: async () =>
        [...rows.values()].filter((row) => row.undeliveredAnswers !== null),
    } as unknown as RunDao;
  });

  const outbox = (profiles?: Pick<ProfileIdentityService, 'ownedOf'>) =>
    new AnswerOutbox(
      em,
      runDao,
      notices,
      attachments,
      profiles as ProfileIdentityService,
    );

  it('keeps an accepted answer until it is handed over, and shows nothing for it', async () => {
    const answers = outbox();
    await answers.accept('run-1', 'card-1', 'Amber');
    await answers.accept('run-1', 'card-2', 'Indigo');
    await answers.handedOver('run-1', ['card-1']);
    expect(rows.get('run-1')!.undeliveredAnswers).not.toContain('Amber');
    expect(rows.get('run-1')!.undeliveredAnswers).toContain('Indigo');

    await answers.handedOver('run-1', ['card-2']);
    expect(rows.get('run-1')!.undeliveredAnswers).toBeNull();
    await answers.notSent('run-1', ['card-1', 'card-2']);
    expect(notSent).not.toHaveBeenCalled();
  });

  it('shows an answer it gives up on once, with the reason', async () => {
    const answers = outbox();
    await answers.accept('run-1', 'card-1', 'Amber');

    await answers.notSent('run-1', ['card-1'], 'the folder is gone');
    await answers.notSent('run-1', ['card-1'], 'the folder is gone');

    expect(notSent.mock.calls).toEqual([
      ['run-1', [], 'the folder is gone', 'Amber', 'card-1'],
    ]);
    expect(rows.get('run-1')!.undeliveredAnswers).toBeNull();
  });

  it.each([
    'keep:\n(1 image attached)',
    'keep:\n(1 image attached — see the next message)',
  ])(
    'shows an answer with its own pictures as worded, %j kept, and hands them out no more',
    async (quote) => {
      const answers = outbox();
      answers.holdPictures(
        'run-1',
        'card-1',
        [{ mediaType: 'image/png', data: 'dock' }],
        `What broke?: ${quote}\n(1 image attached)\nCopy?: ${quote}`,
      );
      await answers.accept(
        'run-1',
        'card-1',
        `What broke?: ${quote}\n(1 image attached — see the next message)\nCopy?: ${quote}`,
      );
      await answers.accept('run-1', 'card-2', 'Indigo');

      await answers.notSent('run-1', ['card-1', 'card-2']);

      expect(notSent.mock.calls).toEqual([
        [
          'run-1',
          [{ id: 'dock.png', mediaType: 'image/png' }],
          undefined,
          `What broke?: ${quote}\n(1 image attached)\nCopy?: ${quote}`,
          'card-1',
        ],
        ['run-1', [], undefined, 'Indigo', 'card-2'],
      ]);
      expect(answers.takePictures('run-1', 'card-1')).toBeNull();
    },
  );

  it('leaves the pictures of an answer the agent has to be sent', async () => {
    const answers = outbox();
    const images = [{ mediaType: 'image/png' as const, data: 'dock' }];
    answers.holdPictures('run-1', 'card-1', images, 'Amber');
    await answers.accept('run-1', 'card-1', 'Amber');
    await answers.handedOver('run-1', ['card-1']);

    expect(await answers.keepPictures('run-1', 'card-1')).toBe(false);
    expect(answers.takePictures('run-1', 'card-1')).toEqual(images);
  });

  it('shows a team member’s answer at the next launch as that member’s', async () => {
    await outbox().accept('run-1', 'card-1', 'Amber', 'worker');
    await outbox().reportLeftOver();

    expect(notSent.mock.calls).toEqual([
      ['run-1', [], undefined, 'Amber', 'card-1', 'worker'],
    ]);
  });

  it('shows nothing for what the next launch put back to the user as a question', async () => {
    await outbox().accept('run-1', 'card-1', 'Go on.', 'worker');
    await outbox().accept('run-2', 'card-2', 'Indigo');
    const askAgain = vi.fn(async (run: { id: string }) => run.id === 'run-1');
    await outbox().reportLeftOver(askAgain);

    expect(askAgain.mock.calls[0]).toEqual([
      expect.objectContaining({ id: 'run-1' }),
      { cardId: 'card-1', text: 'Go on.', memberId: 'worker' },
    ]);
    expect(notSent.mock.calls).toEqual([
      ['run-2', [], undefined, 'Indigo', 'card-2'],
    ]);
    expect(rows.get('run-1')!.undeliveredAnswers).toBeNull();
  });

  it('shows at the next launch what the last one left, once, and only in this profile’s runs', async () => {
    const before = outbox();
    await before.accept('run-1', 'card-1', 'Amber');
    await before.accept('run-2', 'card-2', 'Indigo');

    const profiles = {
      ownedOf: async <T extends { id: string }>(runs: T[]) =>
        runs.filter((run) => run.id === 'run-1'),
    };
    await outbox(profiles).reportLeftOver();
    await outbox(profiles).reportLeftOver();

    expect(notSent.mock.calls).toEqual([
      ['run-1', [], undefined, 'Amber', 'card-1'],
    ]);
    expect(rows.get('run-1')!.undeliveredAnswers).toBeNull();
    expect(rows.get('run-2')!.undeliveredAnswers).toContain('Indigo');
  });
});
