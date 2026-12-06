import { z } from 'zod';

import {
  type CliProfileDirs,
  CliProfileDirsSchema,
} from '../app-settings/app-settings.types';
import { AgentKindSchema } from '../runs/runs.types';

export const MCP_SERVERS_DIR_NAME = 'mcp-servers';
export const MCP_SERVER_SUFFIX = '.mcp.yaml';
export const MCP_GLOBAL_DIR = 'global';
export const MCP_PROJECTS_DIR = 'projects';
export const MCP_KEYCHAIN_SERVICE = 'geniro.mcp';

/** No `__`, so `mcp__geniro_<name>__<tool>` splits at the right place; codex's safe-name rule holds. */
export const MCP_SERVER_NAME_RE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
export const MCP_SERVER_NAME_MAX = 32;

/** Hosts that admit only clients registered in their own catalog. */
export const MCP_BLOCKED_HOSTS: Readonly<Record<string, string>> = {
  'mcp.slack.com': 'Slack lets only clients in its catalog connect.',
  'mcp.figma.com': 'Figma lets only clients in its catalog connect.',
};

export const MCP_SERVER_KINDS = ['remote', 'command'] as const;
export const MCP_TRANSPORTS = ['auto', 'streamable-http', 'sse'] as const;
export type McpTransport = (typeof MCP_TRANSPORTS)[number];
export const MCP_AUTH_KINDS = ['oauth', 'key', 'none'] as const;
/** `unknown`: moved from a CLI with no key and no sign-in record, so only a connection can tell. */
export const MCP_FILE_AUTH_KINDS = [...MCP_AUTH_KINDS, 'unknown'] as const;
export const MCP_SIGN_IN_METHODS = [
  'oauth',
  'header_key',
  'env_secrets',
  'none',
  'unknown',
] as const;
export type McpSignInMethod = (typeof MCP_SIGN_IN_METHODS)[number];
export const MCP_SOURCE_SCOPES = ['user', 'local', 'project'] as const;

const SecretMarkSchema = z.strictObject({ secret: z.literal(true) });
const ValueOrSecretSchema = z.union([z.string().max(4096), SecretMarkSchema]);
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$/;

export const McpMovedFromSchema = z
  .strictObject({
    cli: AgentKindSchema,
    profile: z.string().min(1).max(1024).nullable(),
    scope: z.enum(MCP_SOURCE_SCOPES),
    folder: z.string().min(1).max(4096).nullable().optional(),
    name: z.string().min(1).max(256),
  })
  .meta({ id: 'McpMovedFrom' });
export type McpMovedFrom = z.infer<typeof McpMovedFromSchema>;

/** One `<name>.mcp.yaml` file. Secret values never appear: `{secret: true}` marks one kept in the Keychain. */
export const McpServerFileSchema = z
  .strictObject({
    name: z.string().max(MCP_SERVER_NAME_MAX).regex(MCP_SERVER_NAME_RE),
    kind: z.enum(MCP_SERVER_KINDS),
    url: z.url().max(2048).optional(),
    transport: z.enum(MCP_TRANSPORTS).optional(),
    command: z.string().min(1).max(4096).optional(),
    args: z.array(z.string().max(4096)).max(200).optional(),
    env: z.record(z.string().regex(ENV_NAME), ValueOrSecretSchema).optional(),
    headers: z
      .record(z.string().regex(HEADER_NAME), ValueOrSecretSchema)
      .optional(),
    auth: z.enum(MCP_FILE_AUTH_KINDS).default('none'),
    oauth: z
      .strictObject({ scopes: z.array(z.string().max(256)).max(50).optional() })
      .optional(),
    enabled: z.boolean().default(true),
    movedFrom: z.array(McpMovedFromSchema).max(500).optional(),
  })
  .superRefine((server, ctx) => {
    if (server.kind === 'remote') {
      if (server.url === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'a remote server needs a url',
        });
      } else if (!/^https?:\/\//.test(server.url)) {
        ctx.addIssue({ code: 'custom', message: 'the url must be http(s)' });
      }
      if (server.command !== undefined || server.args !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'a remote server has no command',
        });
      }
    } else {
      if (server.command === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'a command server needs a command',
        });
      }
      if (server.url !== undefined || server.headers !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'a command server has no url or headers',
        });
      }
    }
  });
export type McpServerFile = z.infer<typeof McpServerFileSchema>;

/** What the Keychain item of one server holds, base64 of this JSON. */
export interface McpSecretBundle {
  secrets?: { env?: Record<string, string>; headers?: Record<string, string> };
}

export const MCP_APPROVALS = [
  'approved',
  'unapproved',
  'changed',
  'invalid',
] as const;
export const MCP_SERVER_STATUSES = [
  'ready',
  'needs_sign_in',
  'keys_missing',
  'not_approved',
  'invalid',
  'disabled',
  'not_checked',
  'failed',
] as const;
export type McpServerStatus = (typeof MCP_SERVER_STATUSES)[number];

const SecretNamesSchema = z.strictObject({
  env: z.array(z.string()),
  headers: z.array(z.string()),
});

export const McpRegistryServerSchema = z
  .strictObject({
    id: z.string(),
    scope: z.enum(['global', 'project']),
    projectId: z.string().nullable(),
    name: z.string(),
    kind: z.enum(MCP_SERVER_KINDS).nullable(),
    target: z.string().nullable().describe('The URL, or the command line'),
    signIn: z.enum(MCP_SIGN_IN_METHODS).nullable(),
    approval: z.enum(MCP_APPROVALS),
    status: z.enum(MCP_SERVER_STATUSES),
    detail: z.string().nullable(),
    hash: z.string(),
    text: z.string().describe('The file as it stands, for the review dialog'),
    approvedText: z.string().nullable(),
    secretNames: SecretNamesSchema,
    secretsMissing: z.array(z.string()),
    movedFrom: z.array(McpMovedFromSchema),
    cliCopyOff: z
      .boolean()
      .describe("Its CLI copies are switched off on Geniro's turns"),
    toolCount: z.number().int().nullable(),
    promptCount: z.number().int().nullable(),
    resourceCount: z.number().int().nullable(),
    lastCheckedAt: z
      .string()
      .nullable()
      .describe('When it was last reached, or failed to be'),
  })
  .meta({ id: 'McpRegistryServer' });
export type McpRegistryServer = z.infer<typeof McpRegistryServerSchema>;

export const McpRegistryListSchema = z.object({
  servers: z.array(McpRegistryServerSchema),
  projectDisabled: z
    .array(z.string())
    .describe(
      'The global servers the asked project switched off; [] with no project',
    ),
});

export const McpDiscoveredSourceSchema = z
  .strictObject({
    cli: AgentKindSchema,
    profile: z.string().nullable(),
    profileName: z.string().nullable(),
    scope: z.enum(MCP_SOURCE_SCOPES),
    folder: z.string().nullable(),
    name: z.string(),
    file: z.string().nullable(),
    moved: z.boolean().describe('A registry file already names this source'),
  })
  .meta({ id: 'McpDiscoveredSource' });
export type McpDiscoveredSource = z.infer<typeof McpDiscoveredSourceSchema>;

export const McpDiscoveredServerSchema = z
  .strictObject({
    key: z.string().describe('Stable for one URL or one command line'),
    name: z.string().describe('The registry name it moves under'),
    kind: z.enum(MCP_SERVER_KINDS),
    target: z.string(),
    signIn: z.enum(MCP_SIGN_IN_METHODS),
    secretCount: z
      .number()
      .int()
      .describe('Secret values written in the CLI config, for Copy key'),
    sources: z.array(McpDiscoveredSourceSchema),
    destination: z.enum(['global', 'project', 'no_project']),
    folder: z.string().nullable(),
    projectId: z.string().nullable(),
    projectName: z.string().nullable(),
    blocked: z.string().nullable(),
    nameTaken: z
      .boolean()
      .describe('Its destination list already has the name'),
  })
  .meta({ id: 'McpDiscoveredServer' });
export type McpDiscoveredServer = z.infer<typeof McpDiscoveredServerSchema>;

export const McpDiscoveredListSchema = z.object({
  servers: z.array(McpDiscoveredServerSchema),
  unreadable: z
    .array(
      z.strictObject({
        cli: AgentKindSchema,
        file: z
          .string()
          .nullable()
          .describe('Null when the whole CLI could not be read'),
        reason: z.string(),
      }),
    )
    .describe('CLI configs that could not be read, and why'),
});
export type McpDiscoveredList = z.infer<typeof McpDiscoveredListSchema>;

export const McpDiscoverRequestSchema = z.object({
  profiles: CliProfileDirsSchema,
});

export const McpMoveRequestSchema = z.object({
  profiles: CliProfileDirsSchema,
  keys: z.array(z.string().min(1).max(200)).min(1).max(200),
  toGlobal: z
    .boolean()
    .optional()
    .describe(
      'Move folder servers to the global list instead of their project',
    ),
});

export const McpMoveResultSchema = z.object({
  moved: z.array(z.string()).describe('Registry ids written'),
  skipped: z.array(z.strictObject({ key: z.string(), reason: z.string() })),
});
export type McpMoveResult = z.infer<typeof McpMoveResultSchema>;

const ValueInputSchema = z.strictObject({
  value: z
    .string()
    .max(4096)
    .nullable()
    .describe('Null keeps a secret already stored'),
  secret: z.boolean(),
});

export const McpServerInputSchema = z.strictObject({
  kind: z.enum(MCP_SERVER_KINDS),
  url: z.string().max(2048).optional(),
  transport: z.enum(MCP_TRANSPORTS).optional(),
  command: z.string().max(4096).optional(),
  args: z.array(z.string().max(4096)).max(200).optional(),
  env: z.record(z.string(), ValueInputSchema).optional(),
  headers: z.record(z.string(), ValueInputSchema).optional(),
  auth: z.enum(MCP_AUTH_KINDS),
  enabled: z.boolean().optional(),
});
export type McpServerInput = z.infer<typeof McpServerInputSchema>;

export const McpServerAddRequestSchema = McpServerInputSchema.extend({
  name: z.string().min(1).max(MCP_SERVER_NAME_MAX),
  projectId: z.string().min(1).max(64).nullable(),
});

export const McpServerEditRequestSchema = McpServerInputSchema.extend({
  baseHash: z.string().min(1).max(128),
});

export const McpServerApproveRequestSchema = z.object({
  hash: z.string().min(1).max(128),
});

export const McpProjectDisabledRequestSchema = z.object({
  names: z.array(z.string().max(MCP_SERVER_NAME_MAX)).max(500),
});

export const McpServerRemovedSchema = z.object({ removed: z.boolean() });

/** The DI token of the command runner the Keychain writes go through. */
export const MCP_REGISTRY_COMMAND_RUNNER = Symbol(
  'MCP_REGISTRY_COMMAND_RUNNER',
);

export type { CliProfileDirs };

export interface McpRegistryChangedEvent {
  /** `global` or the project id whose list changed; null for many. */
  scope: string | null;
}
