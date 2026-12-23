const NAME_SEPARATOR = ' · ';

function firstPhrase(role: string | undefined): string {
  return (role ?? '')
    .trim()
    .split(/[.;:\n]| [—–-] /)[0]!
    .trim();
}

/** A member as a page names them: "Nick Fury · Manager" is a name and a job; a name alone takes its job from the start of the role. `mark` follows the job of the one who takes the first message. */
export function personOf(
  label: string,
  role: string | undefined,
  lead: boolean,
): { name: string; job: string; mark: string } {
  const cut = label.indexOf(NAME_SEPARATOR);
  const job =
    cut > 0
      ? label.slice(cut + NAME_SEPARATOR.length).trim()
      : firstPhrase(role);
  return {
    name: cut > 0 ? label.slice(0, cut).trim() : label,
    job,
    mark: !lead ? '' : job === '' ? 'Lead' : `${NAME_SEPARATOR}lead`,
  };
}
