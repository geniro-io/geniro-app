import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  COMMIT_TRAILER_MAX_LENGTH,
  type CommitAttributionSettings,
  type CommitIdentity,
  commitIdentity,
  commitIdentityEnv,
  type CommitMemberFacts,
  DEFAULT_COMMIT_ATTRIBUTION,
  readCommitAttributionSnapshot,
  resolveCommitAttributionMode,
} from './commit-identity';

interface IdentityCase {
  title: string;
  settings: CommitAttributionSettings;
  facts: CommitMemberFacts;
  identity: CommitIdentity | null;
  env: Record<string, string>;
}

const CASES = JSON.parse(
  readFileSync(
    join(__dirname, '..', '__tests__', 'commit-identity-cases.json'),
    'utf8',
  ),
) as IdentityCase[];

const DEV = {
  memberId: 'engineer',
  memberName: 'Tony Stark · Senior Engineer',
  teamName: 'Dev Team',
  teamSlug: 'dev-team',
};

describe('commitIdentity', () => {
  it.each(CASES)('$title', ({ settings, facts, identity, env }) => {
    expect(commitIdentity(settings, facts)).toEqual(identity);
    expect(commitIdentityEnv(settings, facts)).toEqual(env);
  });

  it('defaults to a co-author line under the reserved .invalid domain', () => {
    expect(commitIdentityEnv(DEFAULT_COMMIT_ATTRIBUTION, DEV)).toEqual({
      __GENIRO_COMMIT_TRAILERS:
        'Co-authored-by: Tony Stark · Senior Engineer (Dev Team) <engineer.dev-team@agents.geniro.invalid>',
    });
  });

  it('keeps every co-author line within 100 UTF-8 bytes while the address leaves room, cut with an ASCII ellipsis', () => {
    for (const name of [
      'A',
      'B'.repeat(60),
      'Ü'.repeat(120),
      '🕷️'.repeat(70),
    ]) {
      const identity = commitIdentity(DEFAULT_COMMIT_ATTRIBUTION, {
        ...DEV,
        memberName: name,
        teamName: 'A team whose name runs on for a while',
      });
      expect(
        Buffer.byteLength(identity?.trailers[0] ?? '', 'utf8'),
      ).toBeLessThanOrEqual(COMMIT_TRAILER_MAX_LENGTH);
      expect(identity?.trailers[0]).not.toContain('…');
      expect(identity?.trailers[0]).toContain(
        '<engineer.dev-team@agents.geniro.invalid>',
      );
    }
  });

  it('never words anything but the templates and the team and member facts', () => {
    const identity = commitIdentity(
      { ...DEFAULT_COMMIT_ATTRIBUTION, agentTrailer: true },
      { ...DEV, agent: 'claude', model: 'Opus 5.5' },
    );
    const written = JSON.stringify(identity);
    for (const value of [
      process.env.USER,
      process.env.HOME,
      process.cwd(),
    ].filter((value): value is string => value !== undefined && value !== '')) {
      expect(written).not.toContain(value);
    }
  });

  it('leaves the CLI and model out unless the switch is on', () => {
    const facts = { ...DEV, agent: 'claude', model: 'Opus 5.5' };
    expect(
      commitIdentity(DEFAULT_COMMIT_ATTRIBUTION, facts)?.trailers,
    ).toHaveLength(1);
    expect(
      commitIdentity(
        { ...DEFAULT_COMMIT_ATTRIBUTION, agentTrailer: true },
        facts,
      )?.trailers[1],
    ).toBe('Geniro-Agent: claude · Opus 5.5');
  });
});

describe('resolveCommitAttributionMode', () => {
  it('takes the project, then the team, then the app', () => {
    expect(resolveCommitAttributionMode('coauthor', null, null)).toBe(
      'coauthor',
    );
    expect(resolveCommitAttributionMode('coauthor', null, 'author')).toBe(
      'author',
    );
    expect(resolveCommitAttributionMode('coauthor', 'off', 'author')).toBe(
      'off',
    );
    expect(resolveCommitAttributionMode('off', null, 'coauthor')).toBe(
      'coauthor',
    );
    expect(resolveCommitAttributionMode('author', 'coauthor', 'off')).toBe(
      'coauthor',
    );
  });
});

describe('readCommitAttributionSnapshot', () => {
  it('reads a stored snapshot and refuses anything else', () => {
    expect(
      readCommitAttributionSnapshot(JSON.stringify(DEFAULT_COMMIT_ATTRIBUTION)),
    ).toEqual(DEFAULT_COMMIT_ATTRIBUTION);
    expect(readCommitAttributionSnapshot(null)).toBeNull();
    expect(readCommitAttributionSnapshot('{')).toBeNull();
    expect(
      readCommitAttributionSnapshot(
        JSON.stringify({ ...DEFAULT_COMMIT_ATTRIBUTION, mode: 'everyone' }),
      ),
    ).toBeNull();
  });
});
