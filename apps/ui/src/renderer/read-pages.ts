/** One listing read from its start until it holds `atLeast` rows or ends, with the cursor of what is left. */
export async function readPagesTo<Row, Page, Cursor>(
  atLeast: number,
  read: (cursor: Cursor | null) => Promise<Page>,
  listed: (page: Page) => { rows: readonly Row[]; next: Cursor | null },
): Promise<{ pages: Page[]; rows: Row[]; next: Cursor | null }> {
  const pages: Page[] = [];
  const rows: Row[] = [];
  let next: Cursor | null = null;
  do {
    const page = await read(next);
    const held = listed(page);
    pages.push(page);
    rows.push(...held.rows);
    next = held.next;
  } while (next !== null && rows.length < atLeast);
  return { pages, rows, next };
}
