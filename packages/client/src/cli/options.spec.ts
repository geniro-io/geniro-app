import { describe, expect, it } from 'vitest';

import { parseCommand, UsageError } from './options.js';

describe('parseCommand', () => {
  it.each([
    [
      ['chat', 'Fix it', '--agent', 'linus', '--project', 'shelf'],
      { name: 'chat', agent: 'linus', project: 'shelf', message: 'Fix it' },
    ],
    [
      ['answer', 'c', 'q', '--deny'],
      { name: 'answer', chat: 'c', question: 'q', answer: { allow: false } },
    ],
    [
      ['answer', 'c', 'q', 'UTC'],
      { name: 'answer', chat: 'c', question: 'q', answer: { answer: 'UTC' } },
    ],
    [
      ['login', '--ssh', 'me@box'],
      { name: 'login', at: { ssh: 'me@box', port: 47617 } },
    ],
  ])('reads %j', (argv, command) => {
    expect(parseCommand(argv).command).toEqual(command);
  });

  it.each([
    [['chat', 'Fix', 'it', '--agent', 'linus']],
    [['chat', 'Fix it']],
    [['send', 'c']],
    [['answer', 'c', 'q']],
    [['answer', 'c', 'q', 'UTC', '--allow']],
    [['stop', 'c', '--agent', 'linus']],
    [['login']],
    [['login', '--ssh', '-oProxyCommand=evil']],
    [['login', 'https://a', '--port', '1']],
    [['toString']],
    [['list', '--limit', 'all']],
    [['list', '--nothing']],
  ])('refuses %j', (argv) => {
    expect(() => parseCommand(argv)).toThrow(UsageError);
  });
});
