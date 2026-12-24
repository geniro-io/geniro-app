import { describe, expect, it } from 'vitest';

import type { SessionPrompt } from '../adapter.types';
import { pictureDigest, sessionResumabilityOf } from './session-prompt.utils';

const resumabilityOf = (saved: string[], prompts: string[]) =>
  sessionResumabilityOf(
    saved.map((text) => ({ text })),
    prompts.map((text) => ({ text })),
  );

describe('sessionResumabilityOf', () => {
  it('reads a session with no saved prompt as unsaved, whatever was asked', () => {
    expect(resumabilityOf([], [])).toBe('unsaved');
    expect(resumabilityOf([], ['brief'])).toBe('unsaved');
  });

  it('reads any saved prompt as resumable when none was asked', () => {
    expect(resumabilityOf(['earlier'], [])).toBe('resumable');
  });

  it('finds the asked prompt inside a wrapped, re-flowed saved message', () => {
    expect(
      resumabilityOf(
        ['Reply READY', '<host>rules</host>\n\nNew task:\n  reply   ZEBRA-1'],
        ['Reply READY', 'New task: reply ZEBRA-1'],
      ),
    ).toBe('resumable');
  });

  it('reads earlier prompts without the asked one as prompt-missing', () => {
    expect(
      resumabilityOf(
        ['Reply READY'],
        ['Reply READY', 'New task: reply ZEBRA-1'],
      ),
    ).toBe('prompt-missing');
  });

  it('does not take the asked prompt from a context message or the earlier brief that carries it', () => {
    const saved = [
      '<user_info>tools: Check again before you answer</user_info>',
      '<user_query>Reply READY\n\n<host-context>Check again</host-context></user_query>',
    ];
    expect(resumabilityOf(saved, ['Reply READY', 'Check again'])).toBe(
      'prompt-missing',
    );
    expect(
      resumabilityOf(
        [...saved, '<user_query>Check again</user_query>'],
        ['Reply READY', 'Check again'],
      ),
    ).toBe('resumable');
  });

  it('needs a brief repeated on the thread saved once more for the repeat', () => {
    const briefs = ['Run the checks', 'Run the checks'];
    expect(resumabilityOf(['Run the checks'], briefs)).toBe('prompt-missing');
    expect(resumabilityOf(['Run the checks', 'Run the checks'], briefs)).toBe(
      'resumable',
    );
  });

  it('passes over an earlier brief its session never saved', () => {
    const briefs = ['Reply READY', 'reply ZEBRA-6002', 'reply ZEBRA-7002'];
    expect(
      resumabilityOf(
        ['Reply READY', '[geniro] The app was quit', 'reply ZEBRA-7002'],
        briefs,
      ),
    ).toBe('resumable');
    expect(
      resumabilityOf(['Reply READY', '[geniro] The app was quit'], briefs),
    ).toBe('prompt-missing');
  });

  it.each([
    ['a good token', 'prompt-missing'],
    ['[geniro] The daemon was restarted. Check, then go on.', 'prompt-missing'],
    ['go', 'resumable'],
    ['<user_query>\ngo\n</user_query>', 'resumable'],
    ['<user_query>go</user_query>', 'resumable'],
    ["[geniro] Given again.\n\nThe user's message:\ngo", 'resumable'],
  ])('looks for the asked prompt on lines of its own: %j', (saved, read) => {
    expect(resumabilityOf(['Reply READY', saved], ['Reply READY', 'go'])).toBe(
      read,
    );
  });

  describe('with the message’s id and pictures', () => {
    const red = pictureDigest(Buffer.from('red'));
    const blue = pictureDigest(Buffer.from('blue'));
    it.each<[string, SessionPrompt[], SessionPrompt[], string]>([
      [
        'is found by its id, whatever the CLI made of its words and pictures',
        [{ id: 'm1', text: '', images: [blue] }],
        [{ id: 'm1', text: '', images: [red] }],
        'resumable',
      ],
      [
        'is found by its pictures alone when nothing kept its id',
        [{ id: null, text: '', images: [red] }],
        [{ id: 'm1', text: '', images: [red] }],
        'resumable',
      ],
      [
        'is found in the note that gave its pictures again',
        [{ text: '[geniro] Given again.', images: [red] }],
        [{ id: 'm1', text: '', images: [red] }],
        'resumable',
      ],
      [
        'is not another picture',
        [{ id: null, text: '', images: [blue] }],
        [{ id: 'm1', text: '', images: [red] }],
        'unknown',
      ],
      [
        'is not proved by a store that describes no picture',
        [{ text: 'hello' }],
        [{ id: 'm1', text: '', images: [red] }],
        'unknown',
      ],
      [
        'is not an earlier message of the same words, known by its id',
        [{ id: 'm1', text: 'use it', images: [red] }],
        [
          { id: 'm1', text: 'use it', images: [red] },
          { id: 'm2', text: 'use it', images: [blue] },
        ],
        'prompt-missing',
      ],
      [
        'is not the same words with another picture, in an imported session',
        [{ id: 'cli-1', text: 'use it', images: [blue] }],
        [{ id: 'm1', text: 'use it', images: [red] }],
        'prompt-missing',
      ],
      [
        'is the same words with the same picture when nothing kept its id',
        [{ id: 'cli-1', text: 'use it', images: [red] }],
        [{ id: 'm1', text: 'use it', images: [red] }],
        'resumable',
      ],
      [
        'is not the imported message of the same words and picture, whose row names no picture',
        [{ id: 'cli-1', text: 'use it', images: [red] }],
        [
          { id: 'm1', text: 'use it', images: [] },
          { id: 'm2', text: 'use it', images: [red] },
        ],
        'prompt-missing',
      ],
      [
        'is found by its id with words, though the CLI re-encoded its picture',
        [{ id: 'm1', text: 'use it', images: [blue] }],
        [{ id: 'm1', text: 'use it', images: [red] }],
        'resumable',
      ],
      [
        'is not the same words with another number of pictures',
        [{ text: 'use it', images: [] }],
        [{ text: 'use it', images: [red] }],
        'prompt-missing',
      ],
    ])('%s', (_what, saved, prompts, read) => {
      expect(sessionResumabilityOf(saved, prompts)).toBe(read);
    });
  });
});
