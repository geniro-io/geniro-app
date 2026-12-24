const REFERENCE = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/**
 * A plain value with each `${VAR}`, `${VAR:-default}` and cursor's
 * `${env:VAR}` filled from `env`, as the CLI it was moved from fills it. One
 * the environment does not have stays as written and is named in `unset`.
 */
export function fillEnvReferences(
  value: string,
  env: Readonly<Record<string, string | undefined>>,
): { value: string; used: string[]; unset: string[] } {
  const used: string[] = [];
  const unset: string[] = [];
  const filled = value.replace(
    REFERENCE,
    (written: string, name: string, fallback: string | undefined) => {
      const found = env[name];
      if (found !== undefined) {
        used.push(found);
        return found;
      }
      if (fallback !== undefined) {
        return fallback;
      }
      unset.push(name);
      return written;
    },
  );
  return { value: filled, used, unset };
}
