import { afterEach, describe, expect, it } from 'vitest';

import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import { readSavedRecords } from './plugin-saved-records';

const NOW = new Date('2027-01-04T08:00:00Z');

describe('readSavedRecords', () => {
  afterEach(() => clearSecrets());

  it('reads what to keep, for how long and where, the last line of a key winning', () => {
    const read = readSavedRecords(
      [
        '{"key":"rule:a","value":1}',
        '{"key":"rule:a","value":{"n":2},"days":30}',
        '',
        '{"key":"rule:a","value":"all","shared":true}',
        '{"key":"old","remove":true}',
      ].join('\n'),
      NOW,
    );

    expect(read).toEqual({
      ok: true,
      changes: [
        {
          key: 'rule:a',
          shared: false,
          value: '{"n":2}',
          expiresAt: new Date('2027-02-03T08:00:00Z'),
        },
        { key: 'rule:a', shared: true, value: '"all"', expiresAt: null },
        { key: 'old', shared: false, value: null, expiresAt: null },
      ],
    });
  });

  it('refuses the whole file for one line that does not read, is too long or holds a secret', () => {
    registerSecret('xoxb-secret-value-1234567890', 'test');
    for (const line of [
      'not json',
      '{"key":"a"}',
      JSON.stringify({ key: 'a', value: 'x'.repeat(70 * 1024) }),
      JSON.stringify({ key: 'a', value: 'xoxb-secret-value-1234567890' }),
    ]) {
      expect(
        readSavedRecords(`{"key":"good","value":1}\n${line}`, NOW),
      ).toMatchObject({ ok: false, error: expect.stringContaining('line 2') });
    }
  });
});
