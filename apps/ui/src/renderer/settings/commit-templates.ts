import {
  COMMIT_ADDRESS_MAX_LENGTH,
  COMMIT_MEMBER_PLACEHOLDER,
  COMMIT_TEMPLATE_MAX_LENGTH,
  commitAddress,
  type CommitMemberFacts,
  DEFAULT_COMMIT_ADDRESS_TEMPLATE,
} from '../../shared/commit-identity';

function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const PROBE: CommitMemberFacts = {
  memberId: 'member-1',
  memberName: 'Member',
  teamName: 'Team',
  teamSlug: 'team',
};

function templateProblem(value: string, max: number): string | null {
  const text = value.trim();
  if (text === '') {
    return 'Enter a template.';
  }
  if (text.length > max) {
    return `At most ${max} characters; this has ${text.length}.`;
  }
  if (hasControlCharacter(text)) {
    return 'Remove the invisible control characters.';
  }
  return null;
}

/** Why a name template cannot be saved, or null. The daemon's schema refuses the same. */
export function nameTemplateProblem(value: string): string | null {
  return templateProblem(value, COMMIT_TEMPLATE_MAX_LENGTH);
}

/**
 * Why an address template cannot be saved, or null: the daemon's own limits,
 * and a template that builds no address for a member, which the builder would
 * silently replace with the default's.
 */
export function addressTemplateProblem(value: string): string | null {
  const problem = templateProblem(value, COMMIT_ADDRESS_MAX_LENGTH);
  if (problem !== null) {
    return problem;
  }
  const text = value.trim();
  if (!text.includes(COMMIT_MEMBER_PLACEHOLDER)) {
    return `Put ${COMMIT_MEMBER_PLACEHOLDER} in it, or every member signs with one address.`;
  }
  if (
    text !== DEFAULT_COMMIT_ADDRESS_TEMPLATE &&
    commitAddress(text, PROBE) ===
      commitAddress(DEFAULT_COMMIT_ADDRESS_TEMPLATE, PROBE)
  ) {
    return 'That does not make an email address. Put {member} and {team} before an @ and a domain, such as {member}.{team}@agents.geniro.invalid.';
  }
  return null;
}
