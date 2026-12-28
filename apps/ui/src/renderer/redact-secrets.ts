const SECRETS: readonly (readonly [RegExp, string])[] = [
  [/(\bBearer\s+)[\w.~+/=-]+/gi, '$1[hidden]'],
  [
    /((?:token|secret|password|passwd|api[-_]?key|access[-_]?key|authorization)["']?\s*[:=]\s*["']?)(?!\[hidden\])(?!Bearer\b)[^\s"'&,;)]+/gi,
    '$1[hidden]',
  ],
  [
    /\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|glpat|xox[abpr])[-_][\w-]{12,}/g,
    '[hidden]',
  ],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[hidden]'],
  [/\beyJ[\w-]{8,}\.[\w-]+\.[\w-]+/g, '[hidden]'],
  [/\b[0-9a-f]{32,}\b/gi, '[hidden]'],
];

/** Technical text a person may paste to someone else, with what looks like a key taken out. */
export function redactSecrets(text: string): string {
  return SECRETS.reduce(
    (held, [pattern, replacement]) => held.replace(pattern, replacement),
    text,
  );
}
