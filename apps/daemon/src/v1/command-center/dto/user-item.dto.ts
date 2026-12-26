import { createZodDto } from 'nestjs-zod';

import {
  CreateUserItemSchema,
  UpdateUserItemSchema,
  UserItemSchema,
  UserItemsSchema,
} from '../command-center.types';

export class UserItemDto extends createZodDto(UserItemSchema) {}

export class UserItemsDto extends createZodDto(UserItemsSchema) {}

export class CreateUserItemDto extends createZodDto(CreateUserItemSchema) {}

export class UpdateUserItemDto extends createZodDto(UpdateUserItemSchema) {}
