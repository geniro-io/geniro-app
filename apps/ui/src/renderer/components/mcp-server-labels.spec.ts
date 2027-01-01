import { describe, expect, it } from 'vitest';

import {
  addressOf,
  copyLabelOf,
  failureOf,
  profileNameOf,
  registryStatus,
} from './mcp-server-labels';

describe('addressOf', () => {
  it('reads a URL without its scheme, and a command with each path cut to its last part', () => {
    expect(addressOf('https://mcp.example.test/mcp/')).toBe(
      'mcp.example.test/mcp',
    );
    expect(
      addressOf('/usr/local/bin/node /Users/me/tools/qa-stdio-mcp.cjs u'),
    ).toBe('node qa-stdio-mcp.cjs u');
    expect(addressOf('npx -y @scope/server-x')).toBe('npx -y server-x');
    expect(addressOf(null)).toBe('');
  });
});

describe('registryStatus', () => {
  it('says why a server failed in plain words, never the text it reported', () => {
    expect(
      registryStatus({
        status: 'failed',
        toolCount: null,
        detail: 'Version negotiation probe failed: fetch failed',
      }),
    ).toEqual({ tone: 'bad', word: 'Can’t connect' });
  });

  it('says it is reconnecting, not failed, while Geniro tries a server again by itself', () => {
    expect(
      registryStatus({
        status: 'failed',
        toolCount: null,
        detail: 'Timed out connecting',
        retrying: true,
      }),
    ).toEqual({ tone: 'busy', word: 'Reconnecting…' });
  });

  it('says a server did not accept its keys, and keeps the sign-in for a server that signs in', () => {
    const refused = {
      status: 'needs_sign_in' as const,
      toolCount: null,
      kind: 'remote' as const,
      secretNames: { env: [], headers: ['Authorization', 'X-Api-Key'] },
    };
    expect(registryStatus({ ...refused, signIn: 'header_key' })).toEqual({
      tone: 'bad',
      word: 'Keys not accepted',
    });
    expect(registryStatus({ ...refused, signIn: 'oauth' })).toEqual({
      tone: 'sign_in',
      word: 'Not signed in',
    });
  });
});

describe('failureOf', () => {
  it.each([
    ['No answer in 30 s — mcp.example.test', 'No answer'],
    ['Connection refused — 127.0.0.1:9', 'Nothing answers at its address'],
    ['Command not found — npx-gone', 'Its program was not found'],
    ['Certificate not trusted', 'Its certificate is not trusted'],
    ['ERR 0x80 upstream probe', 'Can’t connect'],
  ])('puts “%s” in plain words and keeps it for a copy', (detail, word) => {
    expect(failureOf(detail)).toMatchObject({ word, raw: detail });
    expect(failureOf(detail).advice).not.toContain(detail);
  });

  it('points at the network when others failed with it, whatever the reason', () => {
    expect(
      failureOf(
        'No answer in 30 s — check your network, others failed too — mcp.example.test',
      ).advice,
    ).toBe('Check your network: others failed too.');
  });

  it('shows a sentence Geniro wrote itself, which says what to do', () => {
    const detail =
      'TOKEN is not set in Geniro’s environment — edit the server on your Mac';
    expect(failureOf(detail)).toEqual({
      word: 'A setting is missing',
      advice: detail,
      raw: null,
    });
  });
});

describe('copyLabelOf', () => {
  it('names a copy by the CLI’s name it is handed, its profile folder’s own name and its server name', () => {
    expect(
      copyLabelOf(
        {
          profile:
            '/Users/me/Library/Application Support/Geniro/agent-configs/claude/work/',
          scope: 'user',
          name: 'linear',
        },
        'Claude',
      ),
    ).toBe('Claude · work · linear');
    expect(
      copyLabelOf(
        {
          profile: null,
          scope: 'connector',
          name: 'claude.ai Linear',
        },
        'Claude',
      ),
    ).toBe('Claude · Default profile · claude.ai Linear · connector');
  });
});

describe('profileNameOf and lastSegmentOf', () => {
  it('names a copy’s own configuration Default, and any other by its folder’s last name', () => {
    expect(profileNameOf(null)).toBe('Default profile');
    expect(profileNameOf('/Users/me/configs/claude/work/')).toBe('work');
    expect(profileNameOf('work')).toBe('work');
  });
});
