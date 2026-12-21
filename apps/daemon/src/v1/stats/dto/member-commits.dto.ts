import { createZodDto } from 'nestjs-zod';

import {
  MemberCommitsAckSchema,
  MemberCommitsInputSchema,
} from '../stats.types';

export class MemberCommitsDto extends createZodDto(MemberCommitsInputSchema) {}

export class MemberCommitsAckDto extends createZodDto(MemberCommitsAckSchema) {}
