import { describe, expect, it } from 'vitest';

import { callTitle, readableCallTitle } from './call-title';

const MESSAGE =
  'Language: Russian. Work: screenshots for the presentation (no code change). Stand slot 3 is up, sign in with the synthetic account.';
const STORED =
  'Language: Russian. Work: screenshots for the presentation (no code change). Sta…';

const OLD_CALLS: [string, string, string][] = [
  [
    'setup labels and a task label on one line',
    MESSAGE,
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
    'a markdown heading and a bullet',
    '## Brief\n- Check the phone layout of the call row',
    'Check the phone layout of the call row',
  ],
  [
    'a preposition in front of a path goes with it',
    'Work: fix the bug in apps/ui/src/renderer/chats/call-block.tsx and add a test',
    'Fix the bug and add a test',
  ],
  [
    'a ticket id and a branch as the only content of a sentence',
    'GEN-822 fix/gen-822-call-titles. Make the row readable.',
    'Make the row readable',
  ],
];

function storedByOlderCalls(message: string): string {
  const chars = [...message.split('\n')[0]!.trim()];
  return chars.length > 80
    ? `${chars.slice(0, 79).join('').trimEnd()}…`
    : chars.join('');
}

describe('readableCallTitle', () => {
  it.each(OLD_CALLS)(
    'reads an older call whose title is the cut first line: %s',
    (_name, message, title) => {
      expect(readableCallTitle(storedByOlderCalls(message), message)).toBe(
        title,
      );
    },
  );

  it('reads the title the screenshot showed, cut to 80 characters with an ellipsis', () => {
    expect(readableCallTitle(STORED, MESSAGE)).toBe(
      'Screenshots for the presentation (no code change)',
    );
  });

  it('keeps a title its caller wrote, whatever it says', () => {
    expect(
      readableCallTitle(
        'Language: Russian — a title the caller chose',
        MESSAGE,
      ),
    ).toBe('Language: Russian — a title the caller chose');
  });

  it('keeps a title with no message to compare it with', () => {
    expect(readableCallTitle(STORED, null)).toBe(STORED);
    expect(readableCallTitle(null, MESSAGE)).toBeNull();
  });

  it('keeps the first line when every sentence of the message is setup', () => {
    expect(
      readableCallTitle('Language: Russian', 'Language: Russian\nBranch: main'),
    ).toBe('Language: Russian');
  });

  it('cuts a long derived title at a word, with an ellipsis, to at most 80 characters', () => {
    const message =
      'Take the screenshots for the presentation of the release across every screen the new call row appears on';
    const title = readableCallTitle(storedByOlderCalls(message), message);

    expect(title).toBe(
      'Take the screenshots for the presentation of the release across every screen…',
    );
    expect([...title!].length).toBeLessThanOrEqual(80);
  });
});

describe('callTitle', () => {
  it('words a broker call id', () => {
    expect(callTitle('call-10')).toBe('Call 10');
    expect(callTitle('x')).toBe('x');
  });
});
