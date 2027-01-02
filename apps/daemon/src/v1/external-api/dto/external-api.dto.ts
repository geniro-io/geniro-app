import { createZodDto } from 'nestjs-zod';

import {
  AnswerExternalSchema,
  ExternalAnsweredSchema,
  ExternalChatPageSchema,
  ExternalChatReadingSchema,
  ExternalChatSchema,
  ExternalErrorSchema,
  ExternalSentSchema,
  ExternalStoppedSchema,
  FollowExternalChatQuerySchema,
  ListExternalChatsQuerySchema,
  ReadExternalChatQuerySchema,
  SendExternalMessageSchema,
  StartChatHereSchema,
  StartChatSchema,
  StartFolderSchema,
  StopExternalChatSchema,
} from '../external-api.types';

export class StartChatDto extends createZodDto(StartChatSchema) {}
export class StartChatHereDto extends createZodDto(StartChatHereSchema) {}
export class StartFolderDto extends createZodDto(StartFolderSchema) {}
export class ListExternalChatsQueryDto extends createZodDto(
  ListExternalChatsQuerySchema,
) {}
export class ReadExternalChatQueryDto extends createZodDto(
  ReadExternalChatQuerySchema,
) {}
export class FollowExternalChatQueryDto extends createZodDto(
  FollowExternalChatQuerySchema,
) {}
export class SendExternalMessageDto extends createZodDto(
  SendExternalMessageSchema,
) {}
export class AnswerExternalDto extends createZodDto(AnswerExternalSchema) {}
export class StopExternalChatDto extends createZodDto(StopExternalChatSchema) {}
export class ExternalChatDto extends createZodDto(
  ExternalChatSchema.meta({ id: undefined }),
) {}
export class ExternalChatPageDto extends createZodDto(ExternalChatPageSchema) {}
export class ExternalChatReadingDto extends createZodDto(
  ExternalChatReadingSchema,
) {}
export class ExternalSentDto extends createZodDto(ExternalSentSchema) {}
export class ExternalAnsweredDto extends createZodDto(ExternalAnsweredSchema) {}
export class ExternalStoppedDto extends createZodDto(ExternalStoppedSchema) {}
export class ExternalErrorDto extends createZodDto(ExternalErrorSchema) {}
