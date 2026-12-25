import { asArray, asString } from './json-util';

/** The cards an answer's row names; betas 150 to 153 wrote the only one as `answersCard`. */
export function cardIdsOf(fields: Record<string, unknown> | null): string[] {
  const named = asArray(fields?.cardIds).flatMap((id) => asString(id) ?? []);
  const only = asString(fields?.answersCard);
  return named.length > 0 || only === null ? named : [only];
}
