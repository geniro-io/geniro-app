import { z } from 'zod';

/** What a create a client may press again names beside the fields of the record. */
export const REPEATED_CREATE_SHAPE = {
  id: z
    .uuid()
    .optional()
    .describe(
      'The id the record takes, chosen by the client; the same request sent again under it is answered with the record it made',
    ),
  earlierIds: z
    .array(z.uuid())
    .max(100)
    .optional()
    .describe(
      'Ids the same draft was sent under before it was changed; while a record one of them made stands, that record is the answer and nothing is made or written',
    ),
};

export interface RepeatedCreate {
  id?: string;
  earlierIds?: string[];
}

/**
 * The live record an earlier press of this create already made, or null and
 * the id a new one may take: none once a deleted record holds it. `find` reads
 * deleted records too. Run it and the create as one turn of the service's queue.
 */
export async function madeByEarlierPress<
  Row extends { deletedAt: Date | null },
>(
  { id, earlierIds = [] }: RepeatedCreate,
  find: (id: string) => Promise<Row | null>,
): Promise<{ made: Row | null; id?: string }> {
  if (id === undefined) {
    return { made: null };
  }
  let taken = false;
  for (const sent of [id, ...earlierIds]) {
    const row = await find(sent);
    if (row?.deletedAt === null) {
      return { made: row };
    }
    taken ||= row !== null && sent === id;
  }
  return { made: null, ...(taken ? {} : { id }) };
}
