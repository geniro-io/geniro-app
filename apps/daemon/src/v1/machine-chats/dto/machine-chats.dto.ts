import { createZodDto } from 'nestjs-zod';

import {
  BroughtCodeSchema,
  ChatPlaceSchema,
  MachineLinksConfigSchema,
  MachinePlacesSchema,
} from '../../machines/machines.types';
import {
  AskedOfChatSchema,
  CopyFileQuerySchema,
  CopyPageSchema,
  CopyRequestSchema,
  FinishedChatsQuerySchema,
  FinishedChatsSchema,
  MachineFactsSchema,
  MachineStartSchema,
  OwnChatsSchema,
  SaidOfChatSchema,
} from '../machine-chats.types';

export class MachineLinksConfigDto extends createZodDto(
  MachineLinksConfigSchema,
) {}
export class BroughtCodeDto extends createZodDto(BroughtCodeSchema) {}
export class ChatPlaceDto extends createZodDto(ChatPlaceSchema) {}
export class MachinePlacesDto extends createZodDto(MachinePlacesSchema) {}
export class MachineFactsDto extends createZodDto(MachineFactsSchema) {}
export class CopyRequestDto extends createZodDto(CopyRequestSchema) {}
export class CopyPageDto extends createZodDto(CopyPageSchema) {}
export class MachineStartDto extends createZodDto(MachineStartSchema) {}
export class AskedOfChatDto extends createZodDto(AskedOfChatSchema) {}
export class SaidOfChatDto extends createZodDto(SaidOfChatSchema) {}
export class FinishedChatsQueryDto extends createZodDto(
  FinishedChatsQuerySchema,
) {}
export class FinishedChatsDto extends createZodDto(FinishedChatsSchema) {}
export class OwnChatsDto extends createZodDto(OwnChatsSchema) {}
export class CopyFileQueryDto extends createZodDto(CopyFileQuerySchema) {}
