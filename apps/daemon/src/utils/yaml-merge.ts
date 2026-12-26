import {
  Document,
  isMap,
  isSeq,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

type Plain = Record<string, unknown>;

function sameValue(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Plain).sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

function idOf(value: unknown): string | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const id = (value as Plain).id;
  return typeof id === 'string' ? id : null;
}

function mergeSeq(doc: Document, seq: YAMLSeq, next: readonly unknown[]): void {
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
    mergeMap(doc, map, value as Plain);
    return map;
  });
}

function mergeMap(doc: Document, map: YAMLMap, next: Plain): void {
  const existing = map.toJSON() as Plain;
  for (const key of Object.keys(existing)) {
    if (!(key in next)) {
      map.delete(key);
    }
  }
  for (const [key, value] of Object.entries(next)) {
    if (key in existing && sameValue(existing[key], value)) {
      continue;
    }
    const node = map.get(key);
    if (isSeq(node) && Array.isArray(value) && value.some(idOf)) {
      mergeSeq(doc, node, value);
    } else if (
      isMap(node) &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      mergeMap(doc, node, value as Plain);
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
 */
export function serializeYaml(value: object, existing?: string | null): string {
  const plain = JSON.parse(JSON.stringify(value)) as Plain;
  if (existing) {
    const doc = parseDocument(existing);
    if (doc.errors.length === 0 && isMap(doc.contents)) {
      mergeMap(doc, doc.contents as YAMLMap, plain);
      return doc.toString();
    }
  }
  return new Document(plain).toString();
}
