import { createZodDto } from 'nestjs-zod';

import {
  RefreshCardsRequestSchema,
  RefreshedCardsSchema,
  TakeIssuesRequestSchema,
  TakenIssuesSchema,
  TrackerConnectionsQuerySchema,
  TrackerConnectionsSchema,
  TrackerIssuesRequestSchema,
  TrackerIssuesSchema,
  UnlinkCardRequestSchema,
} from '../task-trackers.types';

export class TrackerConnectionsQueryDto extends createZodDto(
  TrackerConnectionsQuerySchema,
) {}
export class TrackerConnectionsDto extends createZodDto(
  TrackerConnectionsSchema,
) {}
export class TrackerIssuesRequestDto extends createZodDto(
  TrackerIssuesRequestSchema,
) {}
export class TrackerIssuesDto extends createZodDto(TrackerIssuesSchema) {}
export class TakeIssuesRequestDto extends createZodDto(
  TakeIssuesRequestSchema,
) {}
export class TakenIssuesDto extends createZodDto(TakenIssuesSchema) {}
export class RefreshCardsRequestDto extends createZodDto(
  RefreshCardsRequestSchema,
) {}
export class RefreshedCardsDto extends createZodDto(RefreshedCardsSchema) {}
export class UnlinkCardRequestDto extends createZodDto(
  UnlinkCardRequestSchema,
) {}
