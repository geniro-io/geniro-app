import { describe, expect, it } from 'vitest';

import { redactSecrets } from './redact-secrets';

describe('redactSecrets', () => {
  it.each([
    ['Authorization: Bearer abc.def-123', 'abc.def-123'],
    ['GET /v1/chats?token=9f8e7d6c5b4a&limit=5 failed', '9f8e7d6c5b4a'],
    ['{"apiKey":"s3cr3t-value"}', 's3cr3t-value'],
    ['{"password":"synthetic value two"}', 'value two'],
    [String.raw`{\"password\":\"synthetic value two\"}`, 'value two'],
    [String.raw`{"password":"synthetic \"quoted\" value two"}`, 'value two'],
    ['password: "synthetic\nvalue two"', 'value two'],
    ['password: "synthetic value two', 'value two'],
    ['password: synthetic, value two', 'value two'],
    ['Authorization: Basic c3ludGhldGlj', 'c3ludGhldGlj'],
    ['key sk-ant-api03-abcdefghijklmnop rejected', 'abcdefghijklmnop'],
    ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'abcdefghijkl'],
    [
      'launch 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      '0123456789abcdef',
    ],
  ])('hides the key in %s', (text, secret) => {
    const shown = redactSecrets(text);
    expect(shown).toContain('[hidden]');
    expect(shown).not.toContain(secret);
  });

  it('leaves what a report needs: the message, the stack and the paths', () => {
    const text =
      "TypeError: Cannot read properties of undefined (reading 'id')\n    at Tokens (http://127.0.0.1:5173/assets/App-3f2a1b.js:12:9)\ndaemon exited during startup (code 1), pid 48211";
    expect(redactSecrets(text)).toBe(text);
  });

  it('keeps what stands around a hidden value', () => {
    expect(
      redactSecrets(
        '{"user":"sample","password":"synthetic value two","code":401}\nsecret=synthetic value\n    at read (app.js:1:2)',
      ),
    ).toBe(
      '{"user":"sample","password":"[hidden]","code":401}\nsecret=[hidden]\n    at read (app.js:1:2)',
    );
  });
});
