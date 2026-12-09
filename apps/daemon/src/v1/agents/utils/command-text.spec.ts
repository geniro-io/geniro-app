import { afterEach, describe, expect, it } from 'vitest';

import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import { flattenText, maskedCommand } from './command-text';

afterEach(() => clearSecrets());

describe('maskedCommand', () => {
  it('masks every assignment value and every registered secret, keeping the names', () => {
    registerSecret('s3cr3t-token-value', 'a test token');
    const masked = maskedCommand(
      // As `ps` lists a shell wrapper: the quotes are gone.
      'bash -c GITHUB_TOKEN=ghp_abc123 PORT=3000 pnpm dev --auth s3cr3t-token-value',
    );
    expect(masked).toContain('GITHUB_TOKEN=… PORT=… pnpm dev --auth ');
    expect(masked).not.toContain('ghp_abc123');
    expect(masked).not.toContain('s3cr3t-token-value');
  });

  it('masks an auth header’s credential and a URL’s password, keeping the scheme and the user', () => {
    expect(
      maskedCommand(
        "curl -H 'Authorization: Bearer ghp_abc123' -H 'authorization: basic dXNlcjpwYXNz' https://api.example.com",
      ),
    ).toBe(
      "curl -H 'Authorization: Bearer …' -H 'authorization: basic …' https://api.example.com",
    );
    expect(maskedCommand('http GET api.local "X-Auth: bearer tok_9"')).toBe(
      'http GET api.local "X-Auth: bearer …"',
    );
    expect(
      maskedCommand(
        'psql postgres://qa:PASSWORD@db.local:5432/app -c "select 1"',
      ),
    ).toBe('psql postgres://qa:…@db.local:5432/app -c "select 1"');
  });

  it('leaves a URL with no password, and a command with no credential, as they are', () => {
    expect(maskedCommand('git clone https://user@github.com/a/b')).toBe(
      'git clone https://user@github.com/a/b',
    );
    expect(maskedCommand('echo done')).toBe('echo done');
    expect(maskedCommand('pnpm lint && echo basic checks passed')).toBe(
      'pnpm lint && echo basic checks passed',
    );
  });
});

describe('flattenText', () => {
  it('returns empty for absent/empty text', () => {
    expect(flattenText(undefined, 100)).toBe('');
    expect(flattenText(null, 100)).toBe('');
    expect(flattenText('   ', 100)).toBe('');
  });

  it('collapses interior whitespace and trims', () => {
    expect(flattenText('  You   review\n\tcode.  ', 100)).toBe(
      'You review code.',
    );
  });

  it('truncates with an ellipsis past the cap, leaves shorter text intact', () => {
    expect(flattenText('abcdefghij', 5)).toBe('abcde…');
    expect(flattenText('abcde', 5)).toBe('abcde');
  });
});
