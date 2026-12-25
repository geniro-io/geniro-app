import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { looksSecret } from './secret-like';

describe('looksSecret', () => {
  it.each([
    ['GITHUB_TOKEN', ''],
    ['API_KEY', 'abc'],
    ['DB_PASSWORD', 'x'],
    ['AUTH_HEADER', 'x'],
    ['WEBHOOK_SIGNING', 'x'],
    ['GITHUB', 'ghp_0123456789abcdefABCDEF0123456789abcd'],
    ['OPENAI', 'sk-proj-0123456789abcdefghijklmn'],
    ['STRIPE', 'sk_live_0123456789abcdefghijkl'],
    ['SLACK', 'xoxb-1234567890-0987654321-abcdefghij'],
    ['AWS_ID', 'AKIAIOSFODNN7EXAMPLE'],
    ['GOOGLE', 'AIzaSyA-0123456789abcdefghijklmnopqrst'],
    [
      'SESSION',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl',
    ],
    ['HEADER', 'Bearer abcdefgh12345678'],
    ['DATABASE_URL', 'postgres://app:hunter2@db.local:5432/app'],
    ['HOOK', 'https://hooks.example.com/in?access_token=abc123'],
    ['CLIENT', 'Xk9pQ2mZr7Lw4Tn8Vb3Hc6Jd1Fg5Ys0E'],
    ['DIGEST', '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b'],
  ])('counts %s=%s as a key', (name, value) => {
    expect(looksSecret(name, value)).toBe(true);
  });

  it.each([
    ['WORKSPACE', '/Users/me/Projects/app'],
    ['CONFIG', '~/.config/tool/settings.json'],
    ['MODE', '--read-only'],
    ['FLAGS', '--port=8080 --verbose'],
    ['BASE_URL', 'https://api.example.com/v2/projects'],
    ['PROXY', 'http://127.0.0.1:8080'],
    ['NODE_ENV', 'production'],
    ['LOG_LEVEL', 'debug'],
    ['REGION', 'eu-west-1'],
    ['PORT', '3000'],
    ['PROJECT_NAME', 'my_service_account_name_2024'],
    ['PACKAGE', '@modelcontextprotocol/server-filesystem'],
    ['VERSION', '1.2.3-beta.4'],
    ['LIST', 'alpha,beta,gamma,delta,epsilon'],
    ['GITHUB_TOKEN', '${GITHUB_TOKEN}'],
    ['API_KEY', '${env:API_KEY}'],
    ['AUTH_HEADER', 'Bearer ${TOKEN}'],
  ])('counts %s=%s as a setting', (name, value) => {
    expect(looksSecret(name, value)).toBe(false);
  });
});

describe('twin of the daemon rule', () => {
  it('is byte-identical below its opening comment', () => {
    const body = (file: string) =>
      readFileSync(file, 'utf8').replace(/^\/\*\*[^]*?\*\/\n/, '');
    expect(body(join(__dirname, 'secret-like.ts'))).toBe(
      body(
        join(
          __dirname,
          '../../../daemon/src/v1/mcp-registry/utils/secret-like.ts',
        ),
      ),
    );
  });
});
