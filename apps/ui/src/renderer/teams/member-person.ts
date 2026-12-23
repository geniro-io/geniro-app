const NAME_SEPARATOR = ' · ';

function firstPhrase(role: string | undefined): string {
  return (role ?? '')
    .trim()
    .split(/[.,;:\n]/)[0]!
    .trim();
}

/** A member as a page names them: "Nick Fury · Manager" is a name and a job; a name alone takes its job from the start of the role. */
export function personOf(
  label: string,
  role: string | undefined,
  lead: boolean,
): { name: string; job: string } {
  const cut = label.indexOf(NAME_SEPARATOR);
  const name = cut > 0 ? label.slice(0, cut).trim() : label;
  const job =
    cut > 0
      ? label.slice(cut + NAME_SEPARATOR.length).trim()
      : firstPhrase(role);
  return {
    name,
    job: [job, lead ? (job === '' ? 'Lead' : 'lead') : '']
      .filter((part) => part !== '')
      .join(NAME_SEPARATOR),
  };
}
