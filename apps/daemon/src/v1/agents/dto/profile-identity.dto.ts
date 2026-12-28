import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const ProfileIdentitySchema = z.object({
  id: z
    .string()
    .describe('The permanent id of this Geniro, kept with its database'),
});

export type ProfileIdentityWire = z.infer<typeof ProfileIdentitySchema>;

export class ProfileIdentityDto extends createZodDto(ProfileIdentitySchema) {}
