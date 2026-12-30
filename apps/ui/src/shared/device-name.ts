const KINDS: readonly (readonly [RegExp, string])[] = [
  [/iPhone|iPod/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android.*Mobile/, 'Android phone'],
  [/Android/, 'Android tablet'],
  [/CrOS/, 'Chromebook'],
  [/Windows/, 'Windows PC'],
  [/Macintosh.*Mobile\//, 'iPad'],
  [/Macintosh/, 'Mac'],
  [/Linux/, 'Linux computer'],
];

/** What kind of device a label describes ("iPhone"), or null when it does not say. */
export function deviceKind(label: string): string | null {
  return KINDS.find(([pattern]) => pattern.test(label))?.[1] ?? null;
}

/** A paired device in words. Its label is what its browser calls itself, unless it was given a name. */
export function deviceName(label: string): string {
  if (!label.startsWith('Mozilla/')) {
    return label;
  }
  return deviceKind(label) ?? 'Device';
}
