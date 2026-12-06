import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  McpDiscoveredListSchema,
  McpDiscoverRequestSchema,
  McpMoveRequestSchema,
  McpMoveResultSchema,
  McpOAuthCallbackQuerySchema,
  McpOAuthClientRequestSchema,
  McpProjectDisabledRequestSchema,
  McpRegistryListSchema,
  McpRegistryServerSchema,
  McpServerAddRequestSchema,
  McpServerApproveRequestSchema,
  McpServerEditRequestSchema,
  McpServerRemovedSchema,
  McpSignInStartSchema,
  McpSignInStateSchema,
} from '../mcp-registry.types';

export class McpRegistryListDto extends createZodDto(McpRegistryListSchema) {}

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

export class McpServerRemovedDto extends createZodDto(McpServerRemovedSchema) {}

export class McpSignInStartDto extends createZodDto(McpSignInStartSchema) {}

export class McpSignInStateDto extends createZodDto(McpSignInStateSchema) {}

export class McpOAuthClientRequestDto extends createZodDto(
  McpOAuthClientRequestSchema,
) {}

export class McpOAuthCallbackQueryDto extends createZodDto(
  McpOAuthCallbackQuerySchema,
) {}
