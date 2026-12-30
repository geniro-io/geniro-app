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

export const SyncThereSchema = z
  .record(z.string(), z.unknown())
  .describe('What the machine has of that part; the part itself reads it');
export type SyncThere = z.infer<typeof SyncThereSchema>;

export const SyncGivenSchema = z.object({
  given: z.record(z.string(), z.unknown()),
});
