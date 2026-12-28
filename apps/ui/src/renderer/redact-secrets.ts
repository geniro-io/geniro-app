const KEY =
  '(?:token|secret(?:[-_]?key)?|password|passwd|passphrase|api[-_]?key|access[-_]?key|private[-_]?key|authorization)';

const SECRETS: readonly (readonly [RegExp, string])[] = [
  [/(\bBearer\s+)[\w.~+/=-]+/gi, '$1[hidden]'],
  [new RegExp(`([?&][\\w.-]*${KEY}=)[^\\s&#"<>]+`, 'gi'), '$1[hidden]'],
  // A quoted value ends at its own closing quote. Any other may hold spaces and
  // commas, so it is taken to the end of its line.
  [
    new RegExp(
      `(${KEY}(?:\\\\*["'])?\\s*[:=]\\s*)(?:(\\\\*["'\`])(?:\\\\[\\s\\S]|[^\\\\])*?(?<!\\\\)\\2(?![\\w"'\`])|(?!\\s|\\[hidden\\])[^\\r\\n]+)`,
      'gi',
    ),
    '$1$2[hidden]$2',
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
