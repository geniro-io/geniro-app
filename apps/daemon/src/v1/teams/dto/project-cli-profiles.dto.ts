import { createZodDto } from 'nestjs-zod';

import { ProjectCliProfilesSchema } from '../teams.types';

export class ProjectCliProfilesDto extends createZodDto(
  ProjectCliProfilesSchema,
) {}
