import { describe, expect, it } from 'vitest';

import { maskEmail, readUserInfoAccount } from './agent-descriptor';
import { AGENT_DESCRIPTORS } from './agent-descriptors';
import { readClaudeAccount } from './claude';
import { readCodexAccount } from './codex';

describe('maskEmail', () => {
  it.each([
    ['sergey@example.com', 'ser…@example.com'],
    ['s.r.long@corp.io', 's.r…@corp.io'],
    ['abc@x.dev', 'a…@x.dev'],
    ['a@b.co', 'a…@b.co'],
  ])('keeps only the start of %s', (address, masked) => {
    expect(maskEmail(address)).toBe(masked);
  });

  it.each([
    [''],
    ['no-at-sign'],
    ['@domain.com'],
    ['name@'],
    ['a b@c.d'],
    [42],
    [null],
  ])('answers null for %j, which is not an address', (value) => {
    expect(maskEmail(value)).toBeNull();
  });
});

describe('readClaudeAccount', () => {
  const read = (body: Record<string, unknown>) =>
    readClaudeAccount({
      stdout: JSON.stringify(body),
      stderr: '',
      exitCode: 0,
    });

  it('reads the masked address, the organization and the plan with its tier', () => {
    expect(
      read({
        loggedIn: true,
        email: 'sergey@corp.com',
        orgName: 'Corp Labs',
        subscriptionType: 'max',
        planTier: 'max_5x',
      }),
    ).toEqual({
      email: 'ser…@corp.com',
      organization: 'Corp Labs',
      plan: 'Max 5x',
    });
  });

  it('drops the personal organization claude names after the address', () => {
    expect(
      read({
        loggedIn: true,
        email: 'sergey@example.com',
        orgName: "sergey@example.com's Organization",
        subscriptionType: 'pro',
        planTier: 'other',
      }),
    ).toEqual({ email: 'ser…@example.com', organization: null, plan: 'Pro' });
  });

  it('never passes the full address on', () => {
    const account = read({ loggedIn: true, email: 'sergey@example.com' });

    expect(JSON.stringify(account)).not.toContain('sergey@');
  });

  it('answers null for a reply that names no account', () => {
    expect(read({ loggedIn: true, authMethod: 'claude.ai' })).toBeNull();
    expect(
      readClaudeAccount({ stdout: 'not json', stderr: '', exitCode: 0 }),
    ).toBeNull();
  });
});

describe('readUserInfoAccount', () => {
  it('reads the masked address and the team name, and nothing else', () => {
    expect(
      readUserInfoAccount({
        stdout: JSON.stringify({
          isAuthenticated: true,
          userInfo: {
            email: 'grace@team.dev',
            teamName: 'Platform',
            userId: 1234,
          },
        }),
        stderr: '',
        exitCode: 0,
      }),
    ).toEqual({ email: 'gra…@team.dev', organization: 'Platform', plan: null });
  });

  it('leaves out a team named after the address', () => {
    expect(
      readUserInfoAccount({
        stdout: JSON.stringify({
          userInfo: {
            email: 'grace@team.dev',
            teamName: "grace@team.dev's Team",
          },
        }),
        stderr: '',
        exitCode: 0,
      }),
    ).toEqual({ email: 'gra…@team.dev', organization: null, plan: null });
  });

  it('answers null when the reply has no userInfo', () => {
    expect(
      readUserInfoAccount({
        stdout: JSON.stringify({ isAuthenticated: true }),
        stderr: '',
        exitCode: 0,
      }),
    ).toBeNull();
  });
});

describe('readCodexAccount', () => {
  it.each([
    ['Logged in using ChatGPT\n', 'ChatGPT'],
    ['Logged in using an API key - sk-…\n', 'API key'],
  ])('names the sign-in method of %j', (stderr, plan) => {
    expect(readCodexAccount({ stdout: '', stderr, exitCode: 0 })).toEqual({
      email: null,
      organization: null,
      plan,
    });
  });

  it('answers null for wording it does not know', () => {
    expect(
      readCodexAccount({ stdout: '', stderr: 'Not logged in\n', exitCode: 1 }),
    ).toBeNull();
  });
});

describe('every CLI that reports a sign-in', () => {
  it.each(
    Object.entries(AGENT_DESCRIPTORS).filter(
      ([, descriptor]) => descriptor.loginProbe !== null,
    ),
  )('%s reads its account from the same reply', (_kind, descriptor) => {
    expect(descriptor.loginProbe?.account).toBeTypeOf('function');
  });
});
