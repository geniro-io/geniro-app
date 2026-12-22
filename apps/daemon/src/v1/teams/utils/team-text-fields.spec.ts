import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import {
  notEnglishFields,
  repeatsIn,
  teamTextFields,
  textParts,
} from './team-text-fields';

const SHARED_RULE =
  'Always run the full test suite before you hand any work over to review.';

const TEAM = teamOf(
  [
    member('builder', {
      role: 'Builds the feature.',
      instructions: 'Work in your own worktree.',
      character: 'Terse.',
    }),
    member('reviewer', { role: 'Reviews the diff.' }),
    member('qa', { instructions: '   ' }),
  ],
  {
    instructionBlocks: [
      {
        id: 'all',
        title: 'Everyone',
        text: 'Keep commits small.',
        audience: 'everyone',
      },
      {
        id: 'some',
        title: 'Some',
        text: 'Read the ticket first.',
        audience: ['reviewer', 'qa', 'gone'],
      },
    ],
    stages: [
      {
        id: 'build',
        title: 'Build',
        howToWork: 'Write the code and its tests.',
        goal: 'A draft pull request is open.',
        next: ['review'],
      },
      { id: 'review', title: 'Review', goal: 'Every finding is settled.' },
    ],
  },
);

describe('teamTextFields', () => {
  const fields = teamTextFields(TEAM);

  it('lists every instruction field of the team with its path, and no blank one', () => {
    expect(fields.map((field) => [field.path, field.kind])).toEqual([
      ['members/builder/role', 'role'],
      ['members/builder/instructions', 'instructions'],
      ['members/builder/character', 'character'],
      ['members/reviewer/role', 'role'],
      ['instructionBlocks/all/text', 'block'],
      ['instructionBlocks/some/text', 'block'],
      ['stages/build/howToWork', 'stage-how'],
      ['stages/build/goal', 'stage-goal'],
      ['stages/review/goal', 'stage-goal'],
    ]);
  });

  it('keeps each field text as written', () => {
    expect(
      fields.find((field) => field.path === 'stages/build/howToWork')?.text,
    ).toBe('Write the code and its tests.');
    expect(
      fields.find((field) => field.path === 'members/builder/character')?.text,
    ).toBe('Terse.');
  });

  it('says a role is read by every other member and a private field by its member', () => {
    const readers = (path: string) =>
      fields.find((field) => field.path === path)?.readers;

    expect(readers('members/builder/role')).toEqual(['reviewer', 'qa']);
    expect(readers('members/reviewer/role')).toEqual(['builder', 'qa']);
    expect(readers('members/builder/instructions')).toEqual(['builder']);
    expect(readers('members/builder/character')).toEqual(['builder']);
  });

  it('says a block is read by its audience that names a member, and a stage by everyone', () => {
    const readers = (path: string) =>
      fields.find((field) => field.path === path)?.readers;

    expect(readers('instructionBlocks/all/text')).toEqual([
      'builder',
      'reviewer',
      'qa',
    ]);
    expect(readers('instructionBlocks/some/text')).toEqual(['reviewer', 'qa']);
    expect(readers('stages/build/howToWork')).toEqual([
      'builder',
      'reviewer',
      'qa',
    ]);
    expect(readers('stages/build/goal')).toEqual(['builder', 'reviewer', 'qa']);
  });
});

describe('repeatsIn', () => {
  const field = (path: string, text: string) => ({
    path,
    kind: 'instructions' as const,
    title: path,
    readers: [],
    text,
  });

  it('names every path a sentence is said at, whatever case, spacing and list mark', () => {
    const repeats = repeatsIn([
      field('a', `Intro.\n- ${SHARED_RULE}`),
      field('b', `1. ${SHARED_RULE.toUpperCase()}\nTail.`),
      field(
        'c',
        `Note: nothing. ${SHARED_RULE.replace('the full', 'the   full')}`,
      ),
    ]);

    expect(repeats).toEqual([
      {
        text: SHARED_RULE,
        chars: SHARED_RULE.length,
        paths: ['a', 'b', 'c'],
      },
    ]);
  });

  it('counts a field that says a sentence twice as two places', () => {
    expect(
      repeatsIn([field('a', `${SHARED_RULE} ${SHARED_RULE}`)])[0]?.paths,
    ).toEqual(['a', 'a']);
  });

  it('leaves out a short phrase and a sentence said once or reworded', () => {
    expect(
      repeatsIn([
        field('a', `Be terse. Be terse.\n${SHARED_RULE}`),
        field('b', 'Run every test before you hand work over to a reviewer.'),
      ]),
    ).toEqual([]);
  });

  it('puts the repeat with the most to save first', () => {
    const long = `${SHARED_RULE.slice(0, -1)} and after every rebase onto the base branch.`;
    const repeats = repeatsIn([
      field('a', `${SHARED_RULE}\n${long}`),
      field('b', `${SHARED_RULE}\n${long}`),
    ]);

    expect(repeats.map((repeat) => repeat.text)).toEqual([long, SHARED_RULE]);
  });
});

describe('notEnglishFields', () => {
  it('names each field holding foreign text with its first foreign line', () => {
    const fields = teamTextFields(
      teamOf([
        member('builder', {
          role: 'Builds.',
          instructions: 'Work alone.\nОтвечай по-русски.\nЕщё строка.',
        }),
      ]),
    );

    expect(notEnglishFields(fields)).toEqual([
      { path: 'members/builder/instructions', line: 'Отвечай по-русски.' },
    ]);
  });
});

describe('textParts', () => {
  const lines = (count: number, width: number) =>
    Array.from({ length: count }, (_, index) =>
      `${index} `.padEnd(width, 'x'),
    ).join('\n');

  it.each([
    ['empty', ''],
    ['short', 'One line.'],
    ['exactly one part long', 'a'.repeat(5_000)],
    ['one character past a part', 'a'.repeat(5_001)],
    ['many lines', lines(600, 90)],
    ['one long line of sentences', 'This sentence is said here. '.repeat(900)],
    ['one unbroken word', 'b'.repeat(17_000)],
    ['emoji', '😀'.repeat(6_000)],
    ['windows line ends', `${'word '.repeat(30)}\r\n`.repeat(100)],
    ['a newline at the start', `\n${'c'.repeat(9_000)}`],
  ])(
    'joins back exactly, in parts of at most 5000 characters: %s',
    (_name, text) => {
      const parts = textParts(text);

      expect(parts.join('')).toBe(text);
      expect(parts.filter((part) => part.length > 5_000)).toEqual([]);
    },
  );

  it('cuts after a line when one ends inside the part', () => {
    const parts = textParts(lines(600, 90));

    expect(parts.length).toBeGreaterThan(1);
    expect(parts.slice(0, -1).filter((part) => !part.endsWith('\n'))).toEqual(
      [],
    );
  });

  it('cuts after a sentence when the part holds no line end', () => {
    const parts = textParts('This sentence is said here. '.repeat(900));

    expect(parts.length).toBeGreaterThan(1);
    expect(parts.slice(0, -1).filter((part) => !part.endsWith('. '))).toEqual(
      [],
    );
  });
});
