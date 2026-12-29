const CYRILLIC: Record<string, string> = {
  a: 'аә',
  ae: 'ӕ',
  b: 'б',
  c: 'ћ',
  ch: 'чҽҿӌԭꚇꚓ',
  d: 'дԁԃᲁꙣꚁ',
  dj: 'ђꙉ',
  dz: 'ѕџӡԫꙃꙅꚃꚉ',
  e: 'еёэѣԑᲇ',
  f: 'фѳ',
  g: 'гґғҕҝӷӻ',
  gj: 'ѓ',
  h: 'ҳһԧꚕ',
  i: 'иіѵꙇ',
  j: 'јҗҷҹ',
  k: 'кҟӄԟ',
  kh: 'хӽӿ',
  kj: 'ќ',
  ks: 'ѯ',
  l: 'лӆԉԓԡԯᴫꙥ',
  lj: 'љ',
  m: 'мӎꙧ',
  n: 'нңӈӊԋԣԩꙟ',
  ng: 'ҥ',
  nj: 'њ',
  o: 'оѡѻѽҩөᲂꙍꙩꙫꙭꙮꚙꚛ',
  ot: 'ѿ',
  p: 'пҧԥ',
  ps: 'ѱ',
  q: 'қҡҁԛ',
  r: 'рҏԕԗ',
  s: 'сҫԍᲃ',
  sh: 'шꚗ',
  shch: 'щ',
  t: 'тҭԏᲄᲅᲊꚋꚍ',
  ts: 'цҵꙡꚏꚑ',
  u: 'уўүұѫѹᲈꙋꙛ',
  v: 'вᲀ',
  w: 'ԝ',
  y: 'йыҋꙑ',
  ya: 'яѧѩԙꙗꙙꙝ',
  ye: 'єѥꙓ',
  yi: 'ї',
  yu: 'юѭꙕ',
  z: 'зҙԅԇꙁ',
  zh: 'жꚅ',
};

const LATIN_OF: ReadonlyMap<string, string> = new Map(
  Object.entries(CYRILLIC).flatMap(([latin, letters]) =>
    [...letters].map((letter): [string, string] => [letter, latin]),
  ),
);

/** A Cyrillic letter in Latin ones: a letter with a mark reads as the bare one, a sign without a sound of its own as nothing. */
const latinOf = (letter: string): string =>
  LATIN_OF.get(letter) ??
  [...letter.normalize('NFKD')]
    .map((part) => LATIN_OF.get(part) ?? '')
    .join('');

/** A name as a slug: lowercase Latin letters, digits and dashes; `plugin` when it holds none. */
export function slugOfName(name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFC')
      .replace(/\p{Script=Cyrillic}/gu, latinOf)
      .normalize('NFKD')
      .replace(/\p{M}+/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || 'plugin';
  return /^[a-z0-9]/.test(base) ? base : `p-${base}`;
}
