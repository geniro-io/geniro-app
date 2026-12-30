import {
  AGENT_TRAILER_KEY,
  COAUTHOR_TRAILER_KEY,
  commitAddress,
  type CommitMemberFacts,
  DEFAULT_COMMIT_ADDRESS_TEMPLATE,
} from './commit-identity';

export interface CommitPerson {
  name: string;
  address: string;
}

export interface CommitMarks {
  subject: string;
  coAuthors: CommitPerson[];
  agentLine: string | null;
}

/** What unchanged settings signed with before the address moved to geniro.io: commits made then still carry it. */
export const LEGACY_COMMIT_ADDRESS_TEMPLATE =
  '{member}.{team}@agents.geniro.invalid';

const TRAILER_LINE = /^([A-Za-z0-9][A-Za-z0-9-]*):\s*(.*)$/;

/** `Name <address>`, or null for a value that names no address. */
export function personOf(value: string): CommitPerson | null {
  const match = /^(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(value.trim());
  if (match === null) {
    return null;
  }
  return { name: match[1]!.trim(), address: match[2]!.trim() };
}

/**
 * The subject, the co-authors and the `Geniro-Agent` line of a commit
 * message, read from its last paragraph as git reads a trailer block: every
 * line of it a `Key: value` line.
 */
export function commitMarksOf(message: string): CommitMarks {
  const lines = message.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const subject = (lines[0] ?? '').trim();
  let start = lines.length;
  while (start > 1 && lines[start - 1]!.trim() !== '') {
    start -= 1;
  }
  const block = start > 1 ? lines.slice(start) : [];
  const trailers = block.every((line) => TRAILER_LINE.test(line))
    ? block.map((line) => TRAILER_LINE.exec(line)!)
    : [];
  const coAuthors: CommitPerson[] = [];
  let agentLine: string | null = null;
  for (const [, key, value] of trailers) {
    const lower = key!.toLowerCase();
    if (lower === COAUTHOR_TRAILER_KEY.toLowerCase()) {
      const person = personOf(value!);
      if (person !== null) {
        coAuthors.push(person);
      }
    } else if (
      lower === AGENT_TRAILER_KEY.toLowerCase() &&
      value!.trim() !== ''
    ) {
      agentLine = value!.trim();
    }
  }
  return { subject, coAuthors, agentLine };
}

/** A member a commit can be told apart by: the facts its address is built from. */
export type KnownCommitMember = CommitMemberFacts;

/**
 * The member a commit address belongs to: the member's own address, else the
 * one each template generates, in the order given (the run's own snapshot,
 * then the current one), then the default template's, today's and the earlier.
 */
export function memberOfAddress<Member extends KnownCommitMember>(
  address: string,
  members: readonly Member[],
  addressTemplates: readonly string[],
): Member | null {
  const wanted = address.trim().toLowerCase();
  if (wanted === '') {
    return null;
  }
  for (const template of new Set([
    ...addressTemplates,
    DEFAULT_COMMIT_ADDRESS_TEMPLATE,
    LEGACY_COMMIT_ADDRESS_TEMPLATE,
  ])) {
    const found = members.find(
      (member) => commitAddress(template, member).toLowerCase() === wanted,
    );
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}

/** The member who made a commit: its author, else its first co-author that is a member. */
export function memberOfCommit<Member extends KnownCommitMember>(
  commit: { authorEmail: string; coAuthors: readonly CommitPerson[] },
  members: readonly Member[],
  addressTemplates: readonly string[],
): Member | null {
  for (const address of [
    commit.authorEmail,
    ...commit.coAuthors.map((person) => person.address),
  ]) {
    const member = memberOfAddress(address, members, addressTemplates);
    if (member !== null) {
      return member;
    }
  }
  return null;
}
