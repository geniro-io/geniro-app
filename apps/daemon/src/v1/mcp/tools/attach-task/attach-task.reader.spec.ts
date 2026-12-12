import { describe, expect, it } from 'vitest';

import type { TaskAttachAnswer } from '../../../agents/chat.types';
import {
  attachTaskResultText,
  cardName,
  readAttachTaskArgs,
} from './attach-task.reader';

const ANSWER: TaskAttachAnswer = {
  key: 'GEN-12',
  title: 'Ship it',
  from: 'Done',
  to: 'Done',
  branch: 'feat/billing',
  folder: '/work/billing',
  otherCardWorktree: null,
  delivery: 'answer',
  brief: 'Brief: rebase on main.',
};

describe('readAttachTaskArgs', () => {
  it('reads the card, and the thread when one is named', () => {
    expect(readAttachTaskArgs({ task: 'GEN-12' })).toEqual({
      ok: true,
      query: { task: 'GEN-12' },
    });
    expect(readAttachTaskArgs({ task: 'GEN-12', thread: 'billing' })).toEqual({
      ok: true,
      query: { task: 'GEN-12', thread: 'billing' },
    });
  });

  it('trims a padded card and thread before they are read', () => {
    expect(
      readAttachTaskArgs({ task: '  GEN-12 ', thread: ' billing ' }),
    ).toEqual({
      ok: true,
      query: { task: 'GEN-12', thread: 'billing' },
    });
  });

  it('reads a null thread as absent, as a model sends null for an argument it leaves unset', () => {
    expect(readAttachTaskArgs({ task: 'GEN-12', thread: null })).toEqual({
      ok: true,
      query: { task: 'GEN-12' },
    });
  });

  it('refuses a call with no card, and a blank one', () => {
    expect(readAttachTaskArgs({}).ok).toBe(false);
    expect(readAttachTaskArgs({ task: '' }).ok).toBe(false);
    expect(readAttachTaskArgs({ task: '   ' }).ok).toBe(false);
  });

  it('refuses a blank thread, and a card or thread longer than 200 characters', () => {
    expect(readAttachTaskArgs({ task: 'GEN-12', thread: ' ' }).ok).toBe(false);
    expect(readAttachTaskArgs({ task: 'x'.repeat(201) }).ok).toBe(false);
    expect(
      readAttachTaskArgs({ task: 'GEN-12', thread: 'x'.repeat(201) }).ok,
    ).toBe(false);
    expect(readAttachTaskArgs({ task: 'x'.repeat(200) }).ok).toBe(true);
  });

  it('refuses an argument the schema does not name', () => {
    expect(readAttachTaskArgs({ task: 'GEN-12', force: true }).ok).toBe(false);
  });
});

describe('cardName', () => {
  it('names a card by its key, or by its title when it has none', () => {
    expect(cardName('GEN-12', 'Ship it')).toBe('GEN-12 "Ship it"');
    expect(cardName(null, 'Ship it')).toBe('the card "Ship it"');
  });
});

describe('attachTaskResultText', () => {
  it("says the card is linked to the caller's own thread, then the brief after a blank line", () => {
    expect(attachTaskResultText(ANSWER)).toBe(
      [
        'Linked GEN-12 "Ship it" to this thread.',
        'It stays in Done.',
        'Branch recorded on the card: feat/billing.',
        "The card's brief follows. Work it in this thread, and write the card's report with update_task when you finish.",
        '',
        'Brief: rebase on main.',
      ].join('\n'),
    );
  });

  it('says the card moved from one thread to another, and says where it stays otherwise', () => {
    expect(
      attachTaskResultText({
        ...ANSWER,
        to: 'In progress',
        delivery: 'joined',
      }),
    ).toContain('It moved from Done to In progress.');
    expect(attachTaskResultText(ANSWER)).toContain('It stays in Done.');
    expect(attachTaskResultText(ANSWER)).not.toContain('It moved from');
  });

  it("tells a thread the brief joined its running turn, and leaves the brief out of the caller's answer", () => {
    expect(
      attachTaskResultText({
        ...ANSWER,
        from: 'Done',
        to: 'In progress',
        delivery: 'joined',
      }),
    ).toBe(
      [
        'Linked GEN-12 "Ship it" to the thread.',
        'It moved from Done to In progress.',
        'Branch recorded on the card: feat/billing.',
        "The card's brief was added to the thread's running turn.",
      ].join('\n'),
    );
  });

  it('says the thread was not woken when the brief reached no turn', () => {
    expect(
      attachTaskResultText({
        ...ANSWER,
        to: 'In progress',
        delivery: 'not_delivered',
        brief: null,
      }),
    ).toBe(
      [
        'Linked GEN-12 "Ship it" to the thread.',
        'It moved from Done to In progress.',
        'Branch recorded on the card: feat/billing.',
        'The thread is not working right now and was not woken: it learns of the card on its next turn.',
      ].join('\n'),
    );
  });

  it('says no branch was recorded when the card has none', () => {
    expect(attachTaskResultText({ ...ANSWER, branch: null })).toContain(
      'No branch was recorded on the card (the folder is on its default branch, or has none).',
    );
    expect(attachTaskResultText(ANSWER)).not.toContain(
      'No branch was recorded',
    );
  });

  it("warns when the thread works in another card's worktree, before the delivery line", () => {
    const lines = attachTaskResultText({
      ...ANSWER,
      otherCardWorktree: '/work/other',
    }).split('\n');

    expect(lines).toContain(
      "Warning: the thread works in another card's worktree (/work/other); what it commits there lands on that card's branch.",
    );
    expect(lines.findIndex((line) => line.startsWith('Warning:'))).toBeLessThan(
      lines.findIndex((line) => line.startsWith("The card's brief follows")),
    );
    expect(attachTaskResultText(ANSWER)).not.toContain('Warning:');
  });

  it('names a card without a key by its title', () => {
    expect(attachTaskResultText({ ...ANSWER, key: null })).toMatch(
      /^Linked the card "Ship it" to this thread\.\n/,
    );
  });
});
