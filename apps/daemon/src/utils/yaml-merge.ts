import {
  Document,
  isMap,
  isSeq,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

type Plain = Record<string, unknown>;

/** `value` as JSON with every object's keys in one order, so two alike compare equal as text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Plain).sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

function sameValue(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

function idOf(value: unknown): string | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const id = (value as Plain).id;
  return typeof id === 'string' ? id : null;
}

function recordOf(value: unknown): Plain | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Plain)
    : null;
}

/**
 * What the program reads of the text it patches, at one place of it: a key the
 * text has and this has not is one it does not know, and stays. Undefined
 * where that was not asked, so every key the new value leaves out goes.
 */
type Known = unknown;

/** Entries without an id: each new one takes over the map it says the same as, else the one at its place. */
function mergePlainSeq(
  doc: Document,
  seq: YAMLSeq,
  next: readonly Plain[],
  known: Known,
): void {
  const read = Array.isArray(known) ? (known as unknown[]) : [];
  const held = seq.items.map((item, at) => ({ item, known: read[at] }));
  const taken = new Set<number>();
  const same = next.map((value) => {
    const at = held.findIndex(
      (entry, index) => !taken.has(index) && sameValue(entry.known, value),
    );
    if (at !== -1) {
      taken.add(at);
    }
    return at;
  });
  seq.items = next.map((value, index) => {
    const at =
      same[index] !== -1
        ? same[index]!
        : next.length === held.length && !taken.has(index)
          ? index
          : -1;
    const entry = held[at];
    if (entry === undefined || !isMap(entry.item)) {
      return doc.createNode(value);
    }
    taken.add(at);
    mergeMap(doc, entry.item, value, entry.known);
    return entry.item;
  });
}

function mergeSeq(
  doc: Document,
  seq: YAMLSeq,
  next: readonly unknown[],
  known: Known,
): void {
  const read = new Map(
    (Array.isArray(known) ? (known as unknown[]) : []).map((entry) => [
      idOf(entry),
      entry,
    ]),
  );
  const kept = new Map<string, YAMLMap>();
  for (const item of seq.items) {
    const id = isMap(item) ? item.get('id') : undefined;
    if (isMap(item) && typeof id === 'string' && !kept.has(id)) {
      kept.set(id, item);
    }
  }
  seq.items = next.map((value) => {
    const id = idOf(value);
    const map = id === null ? undefined : kept.get(id);
    if (map === undefined) {
      return doc.createNode(value);
    }
    mergeMap(doc, map, value as Plain, read.get(id));
    return map;
  });
}

function mergeMap(
  doc: Document,
  map: YAMLMap,
  next: Plain,
  known: Known,
): void {
  const existing = map.toJSON() as Plain;
  const read = recordOf(known);
  for (const key of Object.keys(existing)) {
    if (!(key in next) && (read === null || key in read)) {
      map.delete(key);
    }
  }
  for (const [key, value] of Object.entries(next)) {
    if (key in existing && sameValue(existing[key], value)) {
      continue;
    }
    const node = map.get(key);
    if (isSeq(node) && Array.isArray(value) && value.some(idOf)) {
      mergeSeq(doc, node, value, read?.[key]);
    } else if (
      isSeq(node) &&
      read !== null &&
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((entry) => recordOf(entry) !== null)
    ) {
      mergePlainSeq(doc, node, value as Plain[], read[key]);
    } else if (
      isMap(node) &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      mergeMap(doc, node, value as Plain, read?.[key]);
    } else if (value !== null && typeof value === 'object') {
      map.set(key, doc.createNode(value));
    } else {
      map.set(key, value);
    }
  }
}

/**
 * `value` as YAML. With `existing`, the file is patched in place, so the
 * comments on whatever did not change survive; list entries match by `id`.
 * `known` is what the program reads of `existing`: given it, a key it does not
 * know (a newer version's, or the user's own) stays in the file too.
 */
export function serializeYaml(
  value: object,
  existing?: string | null,
  known?: object | null,
): string {
  const plain = JSON.parse(JSON.stringify(value)) as Plain;
  if (existing) {
    const doc = parseDocument(existing);
    if (doc.errors.length === 0 && isMap(doc.contents)) {
      mergeMap(
        doc,
        doc.contents,
        plain,
        known ? JSON.parse(JSON.stringify(known)) : undefined,
      );
      return doc.toString();
    }
  }
  return new Document(plain).toString();
}

/** The text as YAML. A value like `*.example.com` without quotes is an alias, which fails only as it is read out. */
export function yamlValue(
  text: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    return { ok: false, error: doc.errors[0]!.message };
  }
  try {
    return { ok: true, value: doc.toJS() };
  } catch (error) {
    return {
      ok: false,
      error: `${(error as Error).message}; a value that starts with * needs quotes, as in "*.example.com"`,
    };
  }
}

/**
 * `value` as YAML with its keys in `order`, merged into `existing` when that
 * is a readable YAML map, so the user's comments on untouched keys survive.
 * Keys `value` leaves out are removed.
 */
export function orderedYamlText(
  value: object,
  order: readonly string[],
  existing?: string | null,
): string {
  const plain = JSON.parse(JSON.stringify(value)) as Plain;
  const ordered: Plain = {};
  for (const key of order) {
    if (plain[key] !== undefined) {
      ordered[key] = plain[key];
    }
  }
  if (existing) {
    const doc = parseDocument(existing);
    const read = yamlValue(existing);
    if (read.ok && isMap(doc.contents)) {
      const current = read.value as Plain;
      for (const key of Object.keys(current)) {
        if (ordered[key] === undefined) {
          doc.delete(key);
        }
      }
      for (const key of order) {
        if (
          ordered[key] !== undefined &&
          JSON.stringify(current[key]) !== JSON.stringify(ordered[key])
        ) {
          doc.set(key, ordered[key]);
        }
      }
      return doc.toString();
    }
  }
  return new Document(ordered).toString();
}
