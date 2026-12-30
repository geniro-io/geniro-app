import { z } from 'zod';

export const SyncPlaceSchema = z.object({
  home: z.uuid().describe('The Geniro of the Mac that asks'),
  part: z.string().max(60),
});
export const SyncEraseSchema = z.object({
  access: z
    .string()
    .max(100)
    .optional()
    .describe('The access taken back; none when nobody is let in any more'),
});

export const SyncErasedSchema = z
  .object({
    unreturned: z
      .array(z.string())
      .describe(
        'What chats here wrote and a Mac let go has not got, such as "2 notes": it is kept',
      ),
    left: z
      .array(z.string())
      .describe('What could not be taken out or put back'),
  })
  .meta({ id: 'SyncErased' });
export type SyncErased = z.infer<typeof SyncErasedSchema>;

export const SyncThereSchema = z
  .record(z.string(), z.unknown())
  .describe('What the machine has of that part; the part itself reads it');
export type SyncThere = z.infer<typeof SyncThereSchema>;

export const SyncGivenSchema = z.object({
  given: z.record(z.string(), z.unknown()),
});
