import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  AccountConnectionsQuerySchema,
  AccountConnectionsSchema,
  AccountConnectionSwitchSchema,
  McpDiscoveredListSchema,
  McpDiscoverRequestSchema,
  McpMatchingCopiesRequestSchema,
  McpMatchingCopiesSchema,
  McpMoveRequestSchema,
  McpMoveResultSchema,
  McpOAuthCallbackQuerySchema,
  McpOAuthClientRequestSchema,
  McpProjectDisabledRequestSchema,
  McpRegistryListSchema,
  McpRegistryOverviewSchema,
  McpRegistryServerSchema,
  McpServerAddRequestSchema,
  McpServerAddToProjectRequestSchema,
  McpServerApproveRequestSchema,
  McpServerCopyRequestSchema,
  McpServerEditRequestSchema,
  McpServerEnabledRequestSchema,
  McpServerMoveRequestSchema,
  McpServerRemovedSchema,
  McpServerSecretsRequestSchema,
  McpSignInStartSchema,
  McpSignInStateSchema,
  TrackerConnectedSchema,
  TrackerKindParamSchema,
} from '../mcp-registry.types';

export class McpRegistryListDto extends createZodDto(McpRegistryListSchema) {}

export class McpRegistryOverviewDto extends createZodDto(
  McpRegistryOverviewSchema,
) {}

export class McpRegistryServerDto extends createZodDto(
  z.object(McpRegistryServerSchema.shape),
) {}

export class McpDiscoveredListDto extends createZodDto(
  McpDiscoveredListSchema,
) {}

export class McpDiscoverRequestDto extends createZodDto(
  McpDiscoverRequestSchema,
) {}

export class McpMoveRequestDto extends createZodDto(McpMoveRequestSchema) {}

export class McpMoveResultDto extends createZodDto(McpMoveResultSchema) {}

export class McpServerAddRequestDto extends createZodDto(
  McpServerAddRequestSchema,
) {}

export class McpServerEditRequestDto extends createZodDto(
  McpServerEditRequestSchema,
) {}

export class McpServerApproveRequestDto extends createZodDto(
  McpServerApproveRequestSchema,
) {}

export class McpProjectDisabledRequestDto extends createZodDto(
  McpProjectDisabledRequestSchema,
) {}

export class McpProjectDisabledDto extends createZodDto(
  McpProjectDisabledRequestSchema,
) {}

export class TrackerKindParamDto extends createZodDto(TrackerKindParamSchema) {}

export class TrackerConnectedDto extends createZodDto(TrackerConnectedSchema) {}

export class McpServerRemovedDto extends createZodDto(McpServerRemovedSchema) {}

export class McpServerMoveRequestDto extends createZodDto(
  McpServerMoveRequestSchema,
) {}

export class McpServerAddToProjectRequestDto extends createZodDto(
  McpServerAddToProjectRequestSchema,
) {}

export class McpSignInStartDto extends createZodDto(McpSignInStartSchema) {}

export class McpSignInStateDto extends createZodDto(McpSignInStateSchema) {}

export class McpOAuthClientRequestDto extends createZodDto(
  McpOAuthClientRequestSchema,
) {}

export class McpServerEnabledRequestDto extends createZodDto(
  McpServerEnabledRequestSchema,
) {}

export class McpServerCopyRequestDto extends createZodDto(
  McpServerCopyRequestSchema,
) {}

export class McpServerSecretsRequestDto extends createZodDto(
  McpServerSecretsRequestSchema,
) {}

export class McpMatchingCopiesRequestDto extends createZodDto(
  McpMatchingCopiesRequestSchema,
) {}

export class McpMatchingCopiesDto extends createZodDto(
  McpMatchingCopiesSchema,
) {}

export class McpOAuthCallbackQueryDto extends createZodDto(
  McpOAuthCallbackQuerySchema,
) {}

export class AccountConnectionsDto extends createZodDto(
  AccountConnectionsSchema,
) {}

export class AccountConnectionsQueryDto extends createZodDto(
  AccountConnectionsQuerySchema,
) {}

export class AccountConnectionSwitchDto extends createZodDto(
  AccountConnectionSwitchSchema,
) {}
