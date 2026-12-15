import { describe, expect, it } from 'vitest';

import { callTitleFromMessage, readableCallTitle } from './call-title';

const CASES: [string, string, string][] = [
  [
    'a setup label and a task label on one line',
    'Language: Russian. Work: screenshots for the presentation (no code change). Stand slot 3 is up, sign in with the synthetic account.',
    'Screenshots for the presentation (no code change)',
  ],
  [
    'one setup line per line, then the task',
    'Language: Russian\nTicket: GEN-822\nBranch: fix/gen-822-call-titles\nWorktree: /Users/x/repo/.claude/worktrees/gen-822\nWork: take the screenshots for the presentation',
    'Take the screenshots for the presentation',
  ],
  [
    'a pull request number, a commit and a path inside the task',
    'Work: review PR #998 at a1d568451b9b0fb143a194f29a422df4c831c87c in apps/ui/src/renderer/chats',
    'Review',
  ],
  [
    'a message with no setup lines',
    'Find where the call title is made and report the files.',
    'Find where the call title is made and report the files',
  ],
  [
    'a markdown heading and a bullet',
    '## Brief\n- Check the phone layout of the call row',
    'Check the phone layout of the call row',
  ],
  [
    'a ticket id and a branch as the only content of a sentence',
    'GEN-822 fix/gen-822-call-titles. Make the row readable.',
    'Make the row readable',
  ],
  [
    'a preposition in front of a path goes with it',
    'Work: fix the bug in apps/ui/src/renderer/chats/call-block.tsx and add a test',
    'Fix the bug and add a test',
  ],
  [
    'and/or is not a path',
    'Confirm the layout and/or the copy',
    'Confirm the layout and/or the copy',
  ],
];

describe('callTitleFromMessage', () => {
  it.each(CASES)('%s', (_name, message, title) => {
    expect(callTitleFromMessage(message)).toBe(title);
  });

  it('falls back to the first line when every sentence is setup', () => {
    expect(callTitleFromMessage('Language: Russian\nBranch: main')).toBe(
      'Language: Russian',
    );
  });

  it('cuts a long title at a word, with an ellipsis, to at most 80 characters', () => {
    const title = callTitleFromMessage(
      'Take the screenshots for the presentation of the release across every screen the new call row appears on',
    );

    expect([...title].length).toBeLessThanOrEqual(80);
    expect(title.endsWith('…')).toBe(true);
    expect(title).toBe(
      'Take the screenshots for the presentation of the release across every screen…',
    );
  });
});

describe('readableCallTitle', () => {
  const message =
    'Language: Russian. Work: screenshots for the presentation (no code change). Stand slot 3 is up.';
  const stored =
    'Language: Russian. Work: screenshots for the presentation (no code change). Sta…';

  it('rewrites a title that is just the message’s first line, as older calls stored it', () => {
    expect(readableCallTitle(stored, message)).toBe(
      'Screenshots for the presentation (no code change)',
    );
  });

  it('keeps a title its caller wrote, whatever it says', () => {
    expect(
      readableCallTitle(
        'Language: Russian — a title the caller chose',
        message,
      ),
    ).toBe('Language: Russian — a title the caller chose');
  });

  it('keeps a title with no message to compare it with', () => {
    expect(readableCallTitle(stored, null)).toBe(stored);
    expect(readableCallTitle(null, message)).toBeNull();
  });

  it('leaves a title that is already readable as it is', () => {
    expect(
      readableCallTitle('Find the files', 'Find the files\nand report'),
    ).toBe('Find the files');
  });
});
