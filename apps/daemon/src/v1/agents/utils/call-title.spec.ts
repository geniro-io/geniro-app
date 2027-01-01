import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  briefHasText,
  callStartedTitle,
  callTitleFromMessage,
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

describe('callStartedTitle', () => {
  it('serves the title the call was stored with, whoever wrote it', () => {
    expect(
      callStartedTitle({
        title: 'Screenshots for the presentation',
        message: 'Language: Russian. Work: screenshots for the presentation.',
        titleFromMessage: true,
      }),
    ).toBe('Screenshots for the presentation');
    expect(callStartedTitle({ title: 'Mine', message: 'Review PR #12.' })).toBe(
      'Mine',
    );
  });

  it('is null for a call stored with no title', () => {
    expect(callStartedTitle({ title: '', message: 'Fix it' })).toBeNull();
    expect(callStartedTitle({ message: 'Fix it' })).toBeNull();
    expect(callStartedTitle(null)).toBeNull();
  });
});
