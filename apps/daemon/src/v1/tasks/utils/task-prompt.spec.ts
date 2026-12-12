import { describe, expect, it } from 'vitest';

import { TASK_PROMPT_FILES_SHOWN } from '../tasks.types';
import { reportImagePaths } from './report-images';
import {
  attachedTaskLine,
  composeTaskInstructions,
  composeTaskPrompt,
  TASK_REPORT_INSTRUCTIONS,
  TASK_REPORT_INSTRUCTIONS_TEAM,
} from './task-prompt';

describe('the report instructions — the result', () => {
  it('name the create command of both hosts, so the card collects a pull request or a merge request', () => {
    for (const text of [
      TASK_REPORT_INSTRUCTIONS,
      TASK_REPORT_INSTRUCTIONS_TEAM,
    ]) {
      expect(text).toContain('`gh pr create`');
      expect(text).toContain('`glab mr create`');
    }
  });
});

describe('the report instructions — screenshots', () => {
  it('ask both engines for them in the ONE shape the settle collects', () => {
    // The example the instruction gives must itself be something the settle
    // would attach, or the agent is taught a form that is silently dropped.
    for (const text of [
      TASK_REPORT_INSTRUCTIONS,
      TASK_REPORT_INSTRUCTIONS_TEAM,
    ]) {
      expect(text).toMatch(/screenshot/i);
      expect(reportImagePaths(text)).toEqual(['/absolute/path/to/image.png']);
    }
  });

  it('ask for them in the report AND in the chat, never one or the other', () => {
    // "the report OR your final message" let an agent put the pictures on the
    // card alone, and the user reading the thread saw none.
    for (const text of [
      TASK_REPORT_INSTRUCTIONS,
      TASK_REPORT_INSTRUCTIONS_TEAM,
    ]) {
      const sentence = text
        .split('\n')
        .find((line) => /screenshot/i.test(line));
      expect(sentence).toMatch(/BOTH/);
      expect(sentence).toMatch(/in the report AND in your chat message/);
      expect(sentence).not.toMatch(/report or your final message/i);
    }
  });
});

describe('the report instructions — the board tool', () => {
  it('tell both engines that update_task is the only way the card changes', () => {
    // The settle no longer moves a finished card or reads its report out of
    // the transcript, so an agent never told about the tool leaves its card in
    // In progress for good.
    for (const text of [
      TASK_REPORT_INSTRUCTIONS,
      TASK_REPORT_INSTRUCTIONS_TEAM,
    ]) {
      expect(text).toContain('`update_task`');
      expect(text).toContain('`in_review`');
      expect(text).toMatch(/nothing moves the card/);
    }
  });

  it('tells a team member to leave the card to the agent that concludes', () => {
    // Every member of a task team holds the tool; without this each one
    // replaces the card's report with its own slice.
    expect(TASK_REPORT_INSTRUCTIONS_TEAM).toMatch(/leaves the card alone/);
    expect(TASK_REPORT_INSTRUCTIONS).not.toMatch(/leaves the card alone/);
  });
});

/**
 * The half that makes attaching mean anything.
 *
 * A card can carry files; without this the agent working it is never told they
 * exist, and the feature is a list in a panel.
 */
describe('composeTaskPrompt — attached files', () => {
  const file = (path: string) => ({
    id: 'a1',
    name: path.split('/').pop() ?? path,
    path,
    bytes: 10,
  });

  it('names each one by PATH, which is all an agent needs', () => {
    const prompt = composeTaskPrompt(
      { title: 'Ship it', description: 'do the thing' },
      [file('/u/bundle.zip')],
    );

    expect(prompt).toContain('/u/bundle.zip');
  });

  it('puts them LAST, behind the brief', () => {
    // The prompt is what a CLI names the conversation from, so a list of paths
    // at the top titles the chat after somebody's Downloads folder.
    const prompt = composeTaskPrompt({ title: 'Ship it', description: null }, [
      file('/u/bundle.zip'),
    ]);

    expect(prompt.indexOf('Ship it')).toBeLessThan(
      prompt.indexOf('/u/bundle.zip'),
    );
  });

  it('adds nothing at all to a card with no files', () => {
    expect(composeTaskPrompt({ title: 'Ship it', description: null })).toBe(
      'Ship it',
    );
  });

  it('lists at most TASK_PROMPT_FILES_SHOWN paths and says how many more get_task lists', () => {
    const files = Array.from({ length: TASK_PROMPT_FILES_SHOWN + 12 }, (_, i) =>
      file(`/u/shots/${i}.png`),
    );

    const prompt = composeTaskPrompt(
      { title: 'Ship it', description: null },
      files,
    );

    expect(prompt).toContain(`/u/shots/${TASK_PROMPT_FILES_SHOWN - 1}.png`);
    expect(prompt).not.toContain(`/u/shots/${TASK_PROMPT_FILES_SHOWN}.png`);
    expect(prompt).toContain(
      `…and 12 more — get_task lists all ${files.length} with their paths.`,
    );
  });
});

describe('composeTaskInstructions — the card a thread was attached to', () => {
  const card = { identifier: 'KEY-1', title: 'Ship it' };
  const line = attachedTaskLine(card);

  it('puts the attached line first, ahead of the label block and the report ask', () => {
    const text = composeTaskInstructions('LABEL BLOCK', 'agent', card);

    expect(text.startsWith(line)).toBe(true);
    expect(text.indexOf('LABEL BLOCK')).toBeGreaterThan(line.length);
    expect(text.endsWith(TASK_REPORT_INSTRUCTIONS)).toBe(true);
  });

  it('reads as the label block and the report ask when no card was attached', () => {
    expect(composeTaskInstructions('LABEL BLOCK', 'agent')).toBe(
      `LABEL BLOCK\n\n${TASK_REPORT_INSTRUCTIONS}`,
    );
    expect(composeTaskInstructions(null, 'agent')).toBe(
      TASK_REPORT_INSTRUCTIONS,
    );
  });

  it('asks a team thread for the team report ask', () => {
    expect(
      composeTaskInstructions(null, 'team', card).endsWith(
        TASK_REPORT_INSTRUCTIONS_TEAM,
      ),
    ).toBe(true);
  });

  it('names a card with no key by its title alone', () => {
    expect(attachedTaskLine({ identifier: null, title: 'Ship it' })).toContain(
      'the board card "Ship it"',
    );
  });
});
