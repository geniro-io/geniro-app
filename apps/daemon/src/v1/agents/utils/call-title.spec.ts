import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  briefHasText,
  callTitleFromMessage,
  readableCallTitle,
} from './call-title';

interface TitleCase {
  name: string;
  message: string;
  title: string | null;
}

const CASES = JSON.parse(
  readFileSync(
    resolve(__dirname, '../__tests__/call-title-cases.json'),
    'utf8',
  ),
) as TitleCase[];

/** What a call stored before setup lines were skipped carries: its message's first line, cut to 80. */
function storedByOlderCalls(message: string): string {
  const chars = [
    ...message
      .split('\n')
      .find((line) => line.trim() !== '')!
      .trim(),
  ];
  return chars.length > 80
    ? `${chars.slice(0, 79).join('').trimEnd()}…`
    : chars.join('');
}

describe('callTitleFromMessage', () => {
  it.each(CASES)('$name', ({ message, title }) => {
    expect(callTitleFromMessage(message)).toBe(title ?? '');
  });

  it('keeps every title within 80 characters', () => {
    for (const { message } of CASES) {
      expect([...callTitleFromMessage(message)].length).toBeLessThanOrEqual(80);
    }
  });

  it('takes unreadable characters out of a title', () => {
    expect(callTitleFromMessage('Ship\u202E it\u0007 now')).toBe('Ship it now');
  });
});

describe('briefHasText', () => {
  it('is false for blank text and for text that is only unreadable characters', () => {
    expect(briefHasText('  \n\t')).toBe(false);
    expect(briefHasText('\u0007\u202E')).toBe(false);
    expect(briefHasText('Language: Russian')).toBe(true);
  });
});

describe('readableCallTitle', () => {
  it.each(CASES)(
    'reads an older call stored with its first line: $name',
    ({ message, title }) => {
      expect(readableCallTitle(storedByOlderCalls(message), message)).toBe(
        title,
      );
    },
  );

  it('keeps a title its caller wrote, whatever it says', () => {
    expect(
      readableCallTitle(
        'Language: Russian — a title the caller chose',
        'Language: Russian. Work: fix it.',
      ),
    ).toBe('Language: Russian — a title the caller chose');
  });

  it('keeps a title with no message to compare it with, and none without a title', () => {
    expect(readableCallTitle('Fix the header', null)).toBe('Fix the header');
    expect(readableCallTitle(null, 'Fix the header')).toBeNull();
    expect(readableCallTitle('', 'Language: Russian')).toBeNull();
  });
});
