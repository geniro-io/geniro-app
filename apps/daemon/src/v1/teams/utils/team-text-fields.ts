import { notEnglishIn } from '../../agents/utils/english-text';
import { INSTRUCTION_BLOCK_EVERYONE, type Team } from '../teams.types';

export type TeamTextKind =
  'role' | 'instructions' | 'character' | 'block' | 'stage-how' | 'stage-goal';

/** One field of a team's instruction text, and the members whose turns carry it. */
export interface TeamTextField {
  path: string;
  kind: TeamTextKind;
  /** What the editor calls the part it belongs to. */
  title: string;
  readers: string[];
  text: string;
}

/** Every field of a team that some member reads as an instruction, in the team's order. */
export function teamTextFields(
  team: Pick<Team, 'members' | 'instructionBlocks' | 'stages'>,
): TeamTextField[] {
  const everyone = team.members.map((member) => member.id);
  const fields: TeamTextField[] = team.members.flatMap((member) => [
    {
      path: `members/${member.id}/role`,
      kind: 'role' as const,
      title: member.name,
      readers: everyone.filter((id) => id !== member.id),
      text: member.role ?? '',
    },
    {
      path: `members/${member.id}/instructions`,
      kind: 'instructions' as const,
      title: member.name,
      readers: [member.id],
      text: member.instructions ?? '',
    },
    {
      path: `members/${member.id}/character`,
      kind: 'character' as const,
      title: member.name,
      readers: [member.id],
      text: member.character ?? '',
    },
  ]);
  for (const block of team.instructionBlocks) {
    const audience = block.audience;
    fields.push({
      path: `instructionBlocks/${block.id}/text`,
      kind: 'block',
      title: block.title,
      readers:
        audience === INSTRUCTION_BLOCK_EVERYONE
          ? everyone
          : everyone.filter((id) => audience.includes(id)),
      text: block.text,
    });
  }
  for (const stage of team.stages ?? []) {
    fields.push(
      {
        path: `stages/${stage.id}/howToWork`,
        kind: 'stage-how',
        title: stage.title,
        readers: everyone,
        text: stage.howToWork ?? '',
      },
      {
        path: `stages/${stage.id}/goal`,
        kind: 'stage-goal',
        title: stage.title,
        readers: everyone,
        text: stage.goal,
      },
    );
  }
  return fields.filter((field) => field.text.trim() !== '');
}

/** Shorter than this, a sentence said twice is a phrase rather than a rule. */
const MIN_REPEAT_CHARS = 40;
const SHOWN_REPEAT_CHARS = 400;

/** A sentence said in several places, word for word but for case, spacing and list marks. */
export interface TextRepeat {
  text: string;
  chars: number;
  /** The field of every copy; one field twice when it says it twice. */
  paths: string[];
}

function sentencesOf(text: string): string[] {
  return text
    .split('\n')
    .flatMap((line) => line.split(/(?<=[.!?;])\s+/u))
    .map((sentence) => sentence.replace(/^\s*(?:[-*•]|\d+[.)])\s+/u, '').trim())
    .filter((sentence) => sentence.length >= MIN_REPEAT_CHARS);
}

/** Every repeated sentence of a team's text, the one with most to save first. */
export function repeatsIn(fields: readonly TeamTextField[]): TextRepeat[] {
  const seen = new Map<string, TextRepeat>();
  for (const field of fields) {
    for (const sentence of sentencesOf(field.text)) {
      const key = sentence.toLowerCase().replace(/\s+/gu, ' ');
      const known = seen.get(key);
      if (known === undefined) {
        seen.set(key, {
          text: sentence.slice(0, SHOWN_REPEAT_CHARS),
          chars: sentence.length,
          paths: [field.path],
        });
      } else {
        known.paths.push(field.path);
      }
    }
  }
  return [...seen.values()]
    .filter((repeat) => repeat.paths.length > 1)
    .sort(
      (a, b) => b.chars * (b.paths.length - 1) - a.chars * (a.paths.length - 1),
    );
}

/** Each field holding text outside the Latin script, with its first such line. */
export function notEnglishFields(
  fields: readonly TeamTextField[],
): { path: string; line: string }[] {
  return fields.flatMap((field) => {
    const line = notEnglishIn(field.text);
    return line === null ? [] : [{ path: field.path, line }];
  });
}

/** One record's text at most: several fit a page, and a page is never cut inside one. */
const TEXT_PART_CHARS = 5_000;

/** A field's text in parts cut after a line, each short enough to be read whole. */
export function textParts(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > TEXT_PART_CHARS) {
    const lineEnd = rest.lastIndexOf('\n', TEXT_PART_CHARS - 1) + 1;
    const sentenceEnd = rest.lastIndexOf('. ', TEXT_PART_CHARS - 2) + 2;
    const cut =
      lineEnd > 0 ? lineEnd : sentenceEnd > 1 ? sentenceEnd : TEXT_PART_CHARS;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...parts, rest];
}
