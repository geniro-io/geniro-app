import { describe, expect, it } from 'vitest';

import { commitMarksOf, memberOfCommit } from './commit-trailers';

const TONY = {
  memberId: 'engineer',
  memberName: 'Tony Stark · Senior Engineer',
  teamName: 'Dev Team',
  teamSlug: 'dev-team',
};
const PETER = {
  memberId: 'middle',
  memberName: 'Peter Parker',
  teamName: 'Dev Team',
  teamSlug: 'dev-team',
  commitEmail: '123+peter[bot]@users.noreply.github.com',
};
const TEMPLATE = '{member}.{team}@agents.geniro.io';

describe('commitMarksOf', () => {
  it('reads the co-authors and the agent line out of the trailer block, beside the model line', () => {
    expect(
      commitMarksOf(
        [
          'feat(ui): add the commits fold',
          '',
          'Body text: with a colon.',
          '',
          'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>',
          'Co-authored-by: Tony Stark · Senior Engineer (Dev Team) <engineer.dev-team@agents.geniro.io>',
          'Geniro-Agent: claude · Opus 5.5',
          '',
        ].join('\n'),
      ),
    ).toEqual({
      subject: 'feat(ui): add the commits fold',
      coAuthors: [
        { name: 'Claude Opus 5.5', address: 'noreply@anthropic.com' },
        {
          name: 'Tony Stark · Senior Engineer (Dev Team)',
          address: 'engineer.dev-team@agents.geniro.io',
        },
      ],
      agentLine: 'claude · Opus 5.5',
    });
  });

  it('reads no trailers from a body paragraph that is prose, or from a one-line message', () => {
    expect(
      commitMarksOf('fix: x\n\nSee: the notes\nand more prose'),
    ).toMatchObject({
      coAuthors: [],
    });
    expect(commitMarksOf('Co-authored-by: A <a@b.c>')).toEqual({
      subject: 'Co-authored-by: A <a@b.c>',
      coAuthors: [],
      agentLine: null,
    });
  });
});

describe('memberOfCommit', () => {
  it('finds the member by its generated address, its own address, or as the author', () => {
    expect(
      memberOfCommit(
        {
          authorEmail: 'sam@example.com',
          coAuthors: [
            { name: 'Claude', address: 'noreply@anthropic.com' },
            { name: 'x', address: 'ENGINEER.dev-team@agents.geniro.io' },
          ],
        },
        [TONY, PETER],
        [TEMPLATE],
      ),
    ).toBe(TONY);
    expect(
      memberOfCommit(
        {
          authorEmail: '123+peter[bot]@users.noreply.github.com',
          coAuthors: [],
        },
        [TONY, PETER],
        ['{member}@changed.example'],
      ),
    ).toBe(PETER);
  });

  it('finds a member under the run’s own template when the current one has changed', () => {
    const commit = {
      authorEmail: 'sam@example.com',
      coAuthors: [{ name: 'Tony', address: 'engineer@old.example' }],
    };
    expect(
      memberOfCommit(
        commit,
        [TONY],
        ['{member}@old.example', '{member}@new.example'],
      ),
    ).toBe(TONY);
    expect(memberOfCommit(commit, [TONY], ['{member}@new.example'])).toBeNull();
  });

  it.each([
    ['co-author', 'sam@example.com', 'engineer.dev-team@agents.geniro.invalid'],
    ['author', 'engineer.dev-team@agents.geniro.invalid', 'sam@example.com'],
  ])(
    'finds the %s of a commit made before the address moved to geniro.io, whatever the template is now',
    (_role, authorEmail, coAuthor) => {
      const commit = {
        authorEmail,
        coAuthors: [{ name: 'Tony Stark', address: coAuthor }],
      };
      expect(memberOfCommit(commit, [PETER, TONY], [TEMPLATE])).toBe(TONY);
      expect(
        memberOfCommit(commit, [PETER, TONY], ['{member}@own.example']),
      ).toBe(TONY);
    },
  );

  it('reads a commit no member signed as nobody’s', () => {
    expect(
      memberOfCommit(
        { authorEmail: 'sam@example.com', coAuthors: [] },
        [TONY],
        [TEMPLATE],
      ),
    ).toBeNull();
  });
});
