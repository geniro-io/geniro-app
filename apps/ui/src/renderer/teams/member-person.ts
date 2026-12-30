import { plainMarkdownText } from '../chats/brief-text';

const NAME_SEPARATOR = ' · ';

/** An agent's stored name as its two fields: "Nick Fury · Manager". */
export interface NameParts {
  name: string;
  /** The job title, or empty where the name is stored alone. */
  job: string;
}

/** The start of a role, which stands for a job title the name does not give. */
export function firstPhrase(role: string | undefined): string {
  return plainMarkdownText(role ?? '')
    .trim()
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    .split(/[.;:\n]| [—–-] /)[0]!
    .trim();
}

/** The role where it says more than the job title shown for it, else null. */
export function roleBeyond(
  role: string | undefined,
  job: string,
): string | null {
  const text = (role ?? '').trim();
  return text === '' || plainMarkdownText(text).replace(/\.$/, '') === job
    ? null
    : text;
}

/** Split at the first separator, so a job title may hold one of its own. */
export function splitName(label: string): NameParts {
  const cut = label.indexOf(NAME_SEPARATOR);
  return cut > 0
    ? {
        name: label.slice(0, cut).trim(),
        job: label.slice(cut + NAME_SEPARATOR.length).trim(),
      }
    : { name: label, job: '' };
}

/** The one string both fields are stored as; empty while the name is. */
export function joinName({ name, job }: NameParts): string {
  const parts = [name.trim(), job.trim()];
  return parts[0] === ''
    ? ''
    : parts.filter((part) => part !== '').join(NAME_SEPARATOR);
}

/** What a separator typed into the name puts after it moves to the job title; else the same parts. */
export function settleName(parts: NameParts): NameParts {
  const settled = splitName(joinName(parts));
  return settled.name === parts.name.trim() ? parts : settled;
}

/** The name and job title an agent is shown by: with none of its own, the job title of the one it follows. */
export function shownName(label: string, followed?: string): NameParts {
  const own = splitName(label);
  return own.job !== '' || followed === undefined
    ? own
    : { ...own, job: splitName(followed).job };
}

/** A member as a page names them: "Nick Fury · Manager" is a name and a job; a name alone takes its job from the start of the role. `mark` follows the job of the one who takes the first message. */
export function personOf(
  label: string,
  role: string | undefined,
  lead: boolean,
): { name: string; job: string; mark: string } {
  const parts = splitName(label);
  const job = parts.job === '' ? firstPhrase(role) : parts.job;
  return {
    name: parts.name,
    job,
    mark: !lead ? '' : job === '' ? 'Lead' : `${NAME_SEPARATOR}lead`,
  };
}
