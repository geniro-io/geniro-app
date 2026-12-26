import { describe, expect, it } from 'vitest';

import { MAX_NOTIFY_MESSAGE_LENGTH } from '../../../agents/chat.types';
import {
  hostNotifyResultText,
  readHostNotify,
  readHostNotifyAction,
} from './notify-user.reader';

describe('readHostNotify', () => {
  it('reads the message, trimmed', () => {
    expect(readHostNotify({ message: '  Ready at :3000.  ' })).toBe(
      'Ready at :3000.',
    );
  });

  it('caps a long message rather than refusing it', () => {
    const read = readHostNotify({ message: 'x'.repeat(2000) });
    expect(read).toHaveLength(MAX_NOTIFY_MESSAGE_LENGTH);
  });

  it.each([
    ['a blank message', { message: '   ' }],
    ['a non-string message', { message: 42 }],
    ['no message at all', {}],
    ['no arguments', undefined],
    ['an array', ['Ready']],
  ])('refuses %s', (_label, args) => {
    expect(readHostNotify(args)).toBeNull();
  });
});

describe('readHostNotifyAction', () => {
  it('reads what the request asks for, and drops a word that names neither', () => {
    expect(readHostNotifyAction({ action: 'check' })).toBe('check');
    expect(readHostNotifyAction({ action: 'deploy' })).toBeNull();
    expect(readHostNotifyAction({})).toBeNull();
  });
});

describe('hostNotifyResultText', () => {
  it('tells the agent to say it in its reply when nothing could send it', () => {
    expect(
      hostNotifyResultText({ status: 'unavailable', reason: 'no turn' }),
    ).toContain('Say it in your reply instead');
  });
});
