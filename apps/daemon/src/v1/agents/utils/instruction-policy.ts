import { BadRequestException } from '@packages/common';

import type { RunPlace } from '../../projects/projects.types';
import { HOST_KNOWLEDGE_MANAGE_TOOL } from '../chat.types';

export const PLACEMENT = {
  team: "Keep the team portable. Put shared obligations in one block for its actual readers, private behaviour in the member and tone in its character. A project's exceptions belong in its overlay.",
  project:
    'Only rules every agent in this project needs belong in project instructions. A change to how one team works here belongs in its project overlay. Keep repository checks in the repository.',
  overlay:
    "An overlay adds the project's exceptions to the shared team. Name the condition, the affected members and what changes. Do not copy the base rule or assume a matching block id replaces it.",
  memory:
    'Memory holds one durable fact, decision or preference. Use the narrowest audience: project for this project, team for this team across projects, global only for a user or machine fact that holds everywhere. Keep current progress in run notes.',
  knowledge:
    "Knowledge holds occasional procedures, filed where their readers are and no wider. How one team works in every project it serves: that team. A product's rules, infrastructure and commands, for whoever works on it: that project. Global: only what holds whatever the team and the project; a team serving several projects does not make its rules Global. What differs for one team in one project: that difference alone, in the project's overlay of the team, pointing to the shared document, never a copy of it. Decide by who must read it and can open it, never by the chat that is open, a name, a prefix or the current project. Keep the trigger, the reference and the essential safety conditions in instructions, and remove an old copy only once its readers can open the new one.",
} as const;

export const LESSON_WRITES =
  'When automatic writes are enabled, a memory lesson can create a searchable note, refine an entry or promote it into the index within the same scope. A mismatch waits for the user. Instructions and Knowledge always wait for Save.';

export const BEFORE_WRITING =
  'Check existing instructions, memory and knowledge first. Skip a duplicate, refine the original in place, and keep distinct exceptions. If the right destination is unavailable, leave it pending or omit it. Never widen the audience to make a save work.';

export const KNOWLEDGE_BEFORE_SAVING =
  'Before a new document, name its purpose, when it is read and who reads it, then search and read what those readers already see. Already written: answer with its handle and save nothing. Written for the same readers but missing something: change that document, at the rev you read. A stale rev: read it again and redo the edits, never a copy beside it. A place you cannot write to, or readers you are unsure of: ask the user first, never file it wider. Only a purpose of its own earns a separate document; a title alike is neither a duplicate nor a reason to merge.';

export const KNOWLEDGE_SEARCHING =
  'To show a document is absent, search by its topic, by its meaning and by the other names it could carry; one call covers every place this run reads — its project, its team and Global. `Showing N of M` means more matched than were shown: raise `limit` or change the words before you call it absent. The same handle in several searches is one document.';

export const KNOWLEDGE_READING_FIRST =
  'Read a document whole before you change it, replace it or decide a new one is needed: compare what it says, its exceptions and its place with what you hold. The rev it names is the one a change quotes.';

export const KNOWLEDGE_MOVING = `Re-file a document only when the user asked for the move, and move it: ${HOST_KNOWLEDGE_MANAGE_TOOL} with action move takes the same document to Global, a team or a project — handle, text and history kept, never a copy beside it — so every line that names its handle keeps working where its new readers are. Its card names who gains and loses it and which instructions or documents would stop reaching it; when it names any, say so before the user presses. A handle already taken there is refused and nothing is overwritten: ask the user for another. Archive, restore, rename and a delete for good go through the same tool, each on its card and only on the user's words; the user decides from that card, so its reason, and for an archive or a delete what replaces the document and what is lost, must make sense without the chat. Where ${HOST_KNOWLEDGE_MANAGE_TOOL} is not offered, ask the user to do it on the Knowledge page; never copy the document and leave the old one.`;

export const CAUSE_BEFORE_FIX =
  "Before you propose a fix, name the cause and what the agent had in front of it at that moment. A mistake in choosing or using a tool is a fact about the tool: read the tool's own description and the system line that names it, the input the call sent and the answer it got, and where each of those reaches an agent — always in its instructions, only once the description is loaded or described, or only in a refusal after the call. A mistake of judgement is one no tool could have prevented. Documents that drifted apart are a third kind.";

export const TOOL_FIX_FIRST =
  "A tool mistake is fixed at the tool, for every agent and project that uses it, never by a rule about that tool in a role, a project, a memory entry or a lesson. What the tool can decide from its input — a missing field, a wrong order, a repeated call, a value it can check — is code or validation in the tool, with a refusal that names the way on, never prose. What it cannot is said once, where the agent is when it chooses or calls the tool: the system line that names it for when to use it, its description for how — the condition, what a good call returns, its limits, the usual mistake and the way back, and only those the mistake needed. Never copy a tool's description into instructions: when the hint exists and the agent never saw it, the fix is where it is shown, not a second copy.";

export const JUDGEMENT_FIX =
  "A judgement mistake gets one principle that would hold in another project and with another tool, for everyone who can make that mistake and no one else — when it would hold in any project, that is every project, never only the place it happened in: the rule and its condition, never the story of the incident. A limit stays local — in that project, that team's overlay or that member — only when it really holds only there, and is said apart from the principle, never in the same text. A rule that was loaded and broken anyway is never said again, there or in any other text, and gets no sentence added, in its own text or as a new rule beside it. Read what the agent said when it broke it. When a row shows it knew the rule and did otherwise — it named the rule, said the check was still open, or put a request above it — the rule's text is not the cause and stays word for word: what a check or a tool could have caught goes to that check or tool, and what the agent should have done instead is the principle above only when it holds beyond this rule — then an item of its own for its own audience, never a rewrite of the rule or what the rule already requires in other words; otherwise nothing is filed for it. Only a rule a row shows the agent read as meaning something else is reworded in place — words replaced, no sentence added — and only one that sat where it does not apply is moved.";

export const DRIFTED_DOCUMENTS_FIX =
  'Documents or copies that disagree: compare what each says, who can read it and what points to it before you pick one. A number at the end of a name or handle says only that the name was taken, never which is newer. Never settle it by hard-wiring a reference to whichever copy was found first.';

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
