import { BadRequestException } from '@packages/common';

import type { RunPlace } from '../../projects/projects.types';

export const PLACEMENT = {
  team: "Keep the team portable. Put shared obligations in one block for its actual readers, private behaviour in the member and tone in its character. A project's exceptions belong in its overlay.",
  project:
    'Only rules every agent in this project needs belong in project instructions. A change to how one team works here belongs in its project overlay. Keep repository checks in the repository.',
  overlay:
    "An overlay adds the project's exceptions to the shared team. Name the condition, the affected members and what changes. Do not copy the base rule or assume a matching block id replaces it.",
  memory:
    'Memory holds one durable fact, decision or preference. Use the narrowest audience: project for this project, team for this team across projects, global only for a user or machine fact that holds everywhere. Keep current progress in run notes.',
  knowledge:
    'Put occasional procedures in knowledge, scoped to their project or team. Search first. Update the matching document. Keep the trigger, reference and essential safety conditions in instructions. Verify the reader can open it before removing the old text.',
} as const;

export const LESSON_WRITES =
  'When automatic writes are enabled, a memory lesson can create a searchable note, refine an entry or promote it into the index within the same scope. A mismatch waits for the user. Instructions and Knowledge always wait for Save.';

export const BEFORE_WRITING =
  'Check existing instructions, memory and knowledge first. Skip a duplicate, refine the original in place, and keep distinct exceptions. If the right destination is unavailable, leave it pending or omit it. Never widen the audience to make a save work.';

/** What belongs in instructions and what in a knowledge document. */
export const WHAT_GOES_WHERE = [
  'What goes where: keep a mandatory rule with the people who act on it. A long procedure belongs in a knowledge document, leaving in the instructions one line that names the document and when to read it.',
  ...Object.values(PLACEMENT),
  BEFORE_WRITING,
].join(' ');

export function instructionPlace(
  scope: 'global' | 'project' | 'team',
  place: RunPlace,
): RunPlace | undefined {
  if (scope === 'project') {
    return place.projectId === null
      ? undefined
      : { projectId: place.projectId, teamSlug: null };
  }
  if (scope === 'team') {
    return place.teamSlug === null
      ? undefined
      : { projectId: null, teamSlug: place.teamSlug };
  }
  return { projectId: null, teamSlug: null };
}

export function samePlace(a: RunPlace, b: RunPlace): boolean {
  return a.projectId === b.projectId && a.teamSlug === b.teamSlug;
}

export function ruleKey(text: string): string {
  return text
    .trim()
    .replace(/^(?:[-*•]|\d+[.)])\s+/u, '')
    .replace(/\s+/gu, ' ');
}

export function containsRule(text: string, rule: string): boolean {
  const key = ruleKey(rule);
  return (
    key.length > 0 &&
    (ruleKey(text) === key ||
      text.split('\n').some((line) => ruleKey(line) === key))
  );
}

interface InstructionBlockText {
  id: string;
  text: string;
  audience?: 'everyone' | readonly string[];
}

function blockIdentity(block: InstructionBlockText): string {
  const audience = Array.isArray(block.audience)
    ? [...new Set(block.audience)].sort()
    : (block.audience ?? 'everyone');
  return JSON.stringify([audience, block.text.trim()]);
}

export function checkRepeatedBlocks(
  blocks: readonly InstructionBlockText[],
  previous: () => readonly InstructionBlockText[] = () => [],
): void {
  const seen = new Map<string, string[]>();
  let existing: Map<string, number> | undefined;
  for (const b of blocks) {
    if (!b.text.trim()) {
      continue;
    }
    const key = blockIdentity(b);
    const ids = seen.get(key) ?? [];
    ids.push(b.id);
    seen.set(key, ids);
    if (ids.length === 1) {
      continue;
    }
    if (!existing) {
      existing = new Map();
      for (const old of previous()) {
        const oldKey = blockIdentity(old);
        existing.set(oldKey, (existing.get(oldKey) ?? 0) + 1);
      }
    }
    if (ids.length > (existing.get(key) ?? 0)) {
      throw new BadRequestException(
        'DUPLICATE_INSTRUCTION_BLOCK',
        'Blocks ' +
          ids[0] +
          ' and ' +
          b.id +
          ' repeat the same text for the same readers. Keep one block or describe the exception.',
      );
    }
  }
}
