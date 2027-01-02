/**
 * Characters a POSIX shell would act on rather than pass through. Anything
 * outside this set is safe bare, which keeps the common case — a flag and a
 * UUID — readable instead of drowned in quotes.
 */
const SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

/**
 * One argument, quoted only if the shell would otherwise reinterpret it.
 *
 * Single quotes, because inside them a shell expands nothing at all; an
 * embedded quote is closed, escaped and reopened (`'\''`), which is the only
 * form that survives every POSIX shell.
 */
export function shellQuote(arg: string): string {
  if (arg.length === 0) {
    return "''";
  }
  return SAFE.test(arg) ? arg : `'${arg.split("'").join(`'\\''`)}'`;
}
