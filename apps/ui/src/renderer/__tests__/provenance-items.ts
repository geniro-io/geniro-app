/**
 * The pieces of a memory's provenance line inside `scope`, in reading order:
 * the type tag, then each item. The pieces carry no separator between them, so
 * a spec reads one piece's own text rather than the whole line's.
 */
export function provenanceItems(scope: Element): Element[] {
  const line = scope.querySelector('[data-slot="provenance-line"]');
  if (line === null) {
    throw new Error('no provenance line in scope');
  }
  return Array.from(line.children);
}
