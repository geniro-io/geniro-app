import { describe, expect, it } from 'vitest';

import { type JoinLine, readJoinLine, writeJoinLine } from './join-line';

const LINE: JoinLine = {
  user: 'geniro',
  host: '203.0.113.7',
  port: 22,
  expiresAt: new Date('2026-12-29T10:15:00Z'),
  hostKey: `x-_${'H'.repeat(40)}`,
  secret: `s_-${'S'.repeat(40)}`,
};

describe('the line of a server', () => {
  it.each([
    LINE,
    { ...LINE, port: 2222, user: 'ann.b' },
    { ...LINE, host: '2001:db8::7', port: 2222 },
    { ...LINE, host: 'box.example.net' },
  ])('is read as it was written: $user@$host:$port', (line) => {
    expect(readJoinLine(writeJoinLine(line))).toEqual(line);
  });

  it('is found in the whole of what the server printed, and where a terminal broke it', () => {
    const line = writeJoinLine(LINE);
    const broken = `${line.slice(0, 40)}\n  ${line.slice(40, 90)}\r\n${line.slice(90)}`;
    expect(
      readJoinLine(`paste this line:\n\n  ${broken}\n\nIt works once.`),
    ).toEqual(LINE);
  });

  it.each([
    '',
    'ann@box',
    writeJoinLine(LINE).slice(0, -3),
    writeJoinLine(LINE).replace('geniro@', '-oProxyCommand=x@'),
    writeJoinLine(LINE).replace('203.0.113.7', '$(id)'),
  ])('is not read out of %j', (text) => {
    expect(readJoinLine(text)).toBeNull();
  });
});
