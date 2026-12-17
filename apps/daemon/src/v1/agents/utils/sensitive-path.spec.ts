import { describe, expect, it } from 'vitest';

import { isSensitivePath } from './sensitive-path';

describe('isSensitivePath', () => {
  it.each([
    '/repo/.env',
    '/repo/.env.local',
    '/repo/apps/api/.ENV.production',
    '/Users/me/.ssh/config',
    '/Users/me/.ssh/known_hosts',
    '/Users/me/.gnupg/pubring.kbx',
    '/Users/me/keys/server.pem',
    '/Users/me/keys/tls.key',
    '/Users/me/keys/cert.p12',
    '/Users/me/id_rsa',
    '/Users/me/backup/id_ed25519.pub',
    '/Users/me/.npmrc',
    '/Users/me/.netrc',
    '/Users/me/.aws/credentials',
    '/repo/credentials.json',
    '/Users/me/.claude/.credentials.json',
    '/Users/me/.git-credentials',
    '/Users/me/.pgpass',
    '/Users/me/.docker/config.json',
    '/Users/me/.kube/config',
  ])('treats %s as sensitive', (path) => {
    expect(isSensitivePath(path)).toBe(true);
  });

  it.each([
    '/repo/README.md',
    '/repo/src/environment.ts',
    '/repo/docs/keyboard.md',
    '/repo/src/keys.ts',
    '/repo/.env-notes/plan.md',
    '/tmp/report.log',
    '/repo/config.json',
    '/repo/deploy/kube/config',
  ])('reads %s as an ordinary file', (path) => {
    expect(isSensitivePath(path)).toBe(false);
  });
});
