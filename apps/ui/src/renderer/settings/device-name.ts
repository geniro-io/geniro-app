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

/** A paired device in words. Its label is what its browser calls itself, unless it was given a name. */
export function deviceName(label: string): string {
  if (!label.startsWith('Mozilla/')) {
    return label;
  }
  return KINDS.find(([pattern]) => pattern.test(label))?.[1] ?? 'Device';
}
