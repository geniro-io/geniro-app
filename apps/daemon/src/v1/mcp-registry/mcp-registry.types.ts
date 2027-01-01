import { z } from 'zod';

import { AgentMcpServerWireSchema } from '../agents/chat.types';
import {
  type CliProfileDirs,
  CliProfileDirsSchema,
} from '../app-settings/app-settings.types';
import { AgentKindSchema } from '../runs/runs.types';
import { IssueTrackerKindSchema } from './utils/issue-trackers';

export const MCP_SERVERS_DIR_NAME = 'mcp-servers';
export const MCP_SERVER_SUFFIX = '.mcp.yaml';
export const MCP_GLOBAL_DIR = 'global';
export const MCP_PROJECTS_DIR = 'projects';
export const MCP_NPX_DIR = 'npx';
export const MCP_KEYCHAIN_SERVICE = 'geniro.mcp';

/** No `__`, so `mcp__geniro_<name>__<tool>` splits at the right place; codex's safe-name rule holds. */
export const MCP_SERVER_NAME_RE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
export const MCP_SERVER_NAME_MAX = 32;

/** Hosts that admit only clients registered in their own catalog. */
export const MCP_BLOCKED_HOSTS: Readonly<Record<string, string>> = {
  'mcp.slack.com':
    "Can't be moved: Slack allows only its approved apps. It keeps working in your CLIs.",
  'mcp.figma.com':
    "Can't be moved: Figma allows only its approved apps. It keeps working in your CLIs.",
};

export const MCP_SERVER_KINDS = ['remote', 'command'] as const;
export const MCP_TRANSPORTS = ['auto', 'streamable-http', 'sse'] as const;
export type McpTransport = (typeof MCP_TRANSPORTS)[number];
export const MCP_AUTH_KINDS = ['oauth', 'key', 'none'] as const;
/** `unknown`: moved from a CLI with no key and no sign-in record, so only a connection can tell. */
export const MCP_FILE_AUTH_KINDS = [...MCP_AUTH_KINDS, 'unknown'] as const;
/** A remote server set to these signs in with OAuth once a 401 shows it publishes a sign-in. */
export const MCP_SIGN_IN_OFFER_AUTHS: readonly (typeof MCP_FILE_AUTH_KINDS)[number][] =
  ['key', 'none'];
export const MCP_SIGN_IN_METHODS = [
  'oauth',
  'header_key',
  'env_secrets',
  'none',
  'unknown',
] as const;
export type McpSignInMethod = (typeof MCP_SIGN_IN_METHODS)[number];
/** Where a CLI defines a server: its own config scopes, then a Claude plugin and an account connector. */
export const MCP_SOURCE_SCOPES = [
  'user',
  'local',
  'project',
  'plugin',
  'connector',
] as const;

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
    on: z
      .boolean()
      .optional()
      .describe(
        "The CLI keeps loading this copy on Geniro's turns; absent or false switches it off",
      ),
    match: z
      .string()
      .regex(/^[0-9a-f]{16}$/)
      .optional()
      .describe(
        'The hash of the URL or command line it was moved at; a copy defined anew elsewhere is another server',
      ),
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

/** A server's file as the editor reads it: what it runs and how it signs in, a kept secret as `{secret: true}`. */
export const McpServerDefinitionSchema = z
  .strictObject({
    kind: z.enum(MCP_SERVER_KINDS),
    url: z.string().optional(),
    transport: z.enum(MCP_TRANSPORTS).optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), ValueOrSecretSchema).optional(),
    headers: z.record(z.string(), ValueOrSecretSchema).optional(),
    auth: z.enum(MCP_FILE_AUTH_KINDS),
  })
  .meta({ id: 'McpServerDefinition' });
export type McpServerDefinition = z.infer<typeof McpServerDefinitionSchema>;

/** Tokens Geniro's own sign-in got, bound to the server URL they were issued for. */
export interface McpOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  /** Epoch ms; absent when the server named no lifetime. */
  expiresAt?: number;
  scope?: string;
  /** The server URL the tokens were issued for: a changed URL needs a new sign-in. */
  resource: string;
}

export const MCP_OAUTH_CLIENT_KINDS = ['cimd', 'dcr', 'manual'] as const;

/** How Geniro is known to the server's authorization server. */
export interface McpOAuthClient {
  via: (typeof MCP_OAUTH_CLIENT_KINDS)[number];
  clientId: string;
  clientSecret?: string;
  /** The return address it was registered with; a changed daemon port registers again. */
  redirectUri: string;
  /** The authorization server it belongs to; null for a manual client, which serves any. */
  issuer: string | null;
  /** The scope a registered client was registered for; another scope registers again. */
  scope?: string;
}

/** What the Keychain item of one server holds, base64 of this JSON. */
export interface McpSecretBundle {
  secrets?: { env?: Record<string, string>; headers?: Record<string, string> };
  tokens?: McpOAuthTokens;
  client?: McpOAuthClient;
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

export const MCP_SIGN_IN_PROBLEMS = ['client', 'keychain'] as const;

/** Why a server that holds a sign-in wants a new one. */
export const MCP_SIGN_IN_REFUSALS = ['refused', 'no_site'] as const;
export type McpSignInRefusal = (typeof MCP_SIGN_IN_REFUSALS)[number];

/** What a server can offer that the gateway does not pass on to a CLI. */
export const MCP_GATEWAY_DROPS = ['skills', 'tasks'] as const;
export type McpGatewayDrop = (typeof MCP_GATEWAY_DROPS)[number];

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
    offered: z
      .boolean()
      .describe(
        'Agents are given it, unless a project or a member switches it off',
      ),
    detail: z.string().nullable(),
    checking: z.boolean().describe('A connection check of it is under way'),
    retrying: z
      .boolean()
      .describe(
        'It worked before, stopped answering, and Geniro is trying it again by itself: nothing for the user to do yet',
      ),
    hash: z.string(),
    text: z.string().describe('The file as it stands, for the review dialog'),
    definition: McpServerDefinitionSchema.nullable().describe(
      'What the file defines, for the editor; null while it does not read',
    ),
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
    gatewayDrops: z
      .array(z.enum(MCP_GATEWAY_DROPS))
      .describe(
        "What the server declared at its last check that reaches a CLI only through the CLI's own copy: `skills` (Skills over MCP), `tasks` (MCP Tasks, which Geniro follows to the end itself, so the call cannot run in the background). Empty until it was reached",
      ),
    lastCheckedAt: z
      .string()
      .nullable()
      .describe('When it was last reached, or failed to be'),
    signedIn: z
      .boolean()
      .describe("Geniro holds a sign-in for the server's current URL"),
    signInProblem: z
      .enum(MCP_SIGN_IN_PROBLEMS)
      .nullable()
      .describe(
        'Why its last sign-in failed, while the server still needs one because of it: `client` — the provider refused Geniro as a client; `keychain` — the sign-in could not be saved to the macOS Keychain. Null otherwise',
      ),
    tracker: IssueTrackerKindSchema.nullable().describe(
      'The issue tracker it leads to, whose issues the board can take; null for any other server',
    ),
    signInRefused: z
      .enum(MCP_SIGN_IN_REFUSALS)
      .nullable()
      .describe(
        'A browser sign-in that works no more for what it was asked: `refused` — the server answered 401 or 403, or the last press that read a tracker through it was refused; `no_site` — that press found no Jira site. Null otherwise. It changes neither `status` nor `offered`',
      ),
  })
  .meta({ id: 'McpRegistryServer' });
export type McpRegistryServer = z.infer<typeof McpRegistryServerSchema>;

export const AccountConnectionsOffSchema = z
  .object({
    agent: AgentKindSchema,
    names: z
      .array(z.string())
      .describe('The connections switched off by themselves'),
    allPrefix: z
      .string()
      .nullable()
      .describe(
        'Set while every connection of the account is off: the prefix of their names',
      ),
  })
  .meta({ id: 'AccountConnectionsOff' });

export const McpRegistryListSchema = z.object({
  servers: z.array(McpRegistryServerSchema),
  projectDisabled: z
    .array(z.string())
    .describe(
      'The global servers the asked project switched off; [] with no project',
    ),
  redirectUri: z
    .string()
    .nullable()
    .describe(
      "Geniro's sign-in return address, for a client registered by hand; null while it is still starting",
    ),
  accountConnections: z
    .array(AccountConnectionsOffSchema)
    .describe(
      'What is off for every agent, one entry per agent app whose account connections Geniro can keep off',
    ),
});
export type McpRegistryList = z.infer<typeof McpRegistryListSchema>;

export const McpRegistryOverviewSchema = z.object({
  servers: z
    .array(McpRegistryServerSchema)
    .describe("The global servers and every project's own"),
  projects: z
    .array(
      z.strictObject({
        id: z.string(),
        name: z.string(),
        disabled: z
          .array(z.string())
          .describe('The global servers the project switched off, by name'),
      }),
    )
    .describe('Every project, in the order the projects are listed'),
  trackers: z
    .array(
      z.strictObject({
        kind: IssueTrackerKindSchema,
        title: z.string(),
        added: z
          .boolean()
          .describe('A global connection to it is already in the list'),
      }),
    )
    .describe('The issue trackers Connect can add'),
  redirectUri: McpRegistryListSchema.shape.redirectUri,
});
export type McpRegistryOverview = z.infer<typeof McpRegistryOverviewSchema>;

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
    id: z.string().describe('Names this source in a move'),
    ticked: z
      .boolean()
      .describe(
        'Moved by default: every profile of a server with no sign-in, only the first profile of each CLI for one signed in or keyed',
      ),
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
    keyInDefinition: z
      .boolean()
      .describe(
        'A key is written into its address or command line, so it is added by hand with the key in a secret field',
      ),
    nameTaken: z
      .boolean()
      .describe('Its destination list already has the name'),
    inGeniro: z
      .string()
      .nullable()
      .describe(
        'The registry id of a server in its destination with this same URL or command line; a move adds its sources there',
      ),
    heldIn: z
      .array(z.string())
      .describe(
        'Registry ids, in any place, of Geniro servers with the same URL or command line',
      ),
    renamedFrom: z
      .string()
      .nullable()
      .describe(
        'The name another server of the same list was found under; this one moves under its own name',
      ),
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

const McpProfileFilterSchema = z.strictObject({
  agentKind: AgentKindSchema,
  dir: z
    .string()
    .min(1)
    .max(4096)
    .nullable()
    .describe("The profile's folder; null for the CLI's default profile"),
});

export const McpDiscoverRequestSchema = z.object({
  profiles: CliProfileDirsSchema,
  only: McpProfileFilterSchema.optional().describe(
    'List only the servers this profile has that are not moved yet',
  ),
});

export const McpMoveItemSchema = z.strictObject({
  key: z.string().min(1).max(200),
  name: z
    .string()
    .min(1)
    .max(MCP_SERVER_NAME_MAX)
    .optional()
    .describe('The registry name to move it under; its found name by default'),
  sources: z
    .array(z.string().min(1).max(8192))
    .max(500)
    .optional()
    .describe(
      'The source ids to move and switch off; the ticked ones by default',
    ),
  toGlobal: z
    .boolean()
    .optional()
    .describe('Move a folder server to the global list instead of its project'),
  projectId: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe('Move it into this project instead of where it was found'),
  keepCopiesOn: z
    .boolean()
    .optional()
    .describe(
      "Tie the chosen CLI copies to the server but leave them on on Geniro's turns",
    ),
});
export type McpMoveItem = z.infer<typeof McpMoveItemSchema>;

export const McpMoveRequestSchema = z.object({
  profiles: CliProfileDirsSchema,
  items: z.array(McpMoveItemSchema).min(1).max(200),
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
  storedAs: z
    .string()
    .max(128)
    .optional()
    .describe(
      'The name a kept secret is stored under, when the edit renames it',
    ),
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

export const TrackerKindParamSchema = z.object({
  kind: IssueTrackerKindSchema,
});

export const TrackerConnectedSchema = z.object({
  name: z.string().describe('The global connection, added or already there'),
});

export const McpServerRemovedSchema = z.object({ removed: z.boolean() });

export const McpServerMoveRequestSchema = z.strictObject({
  projectId: z
    .string()
    .min(1)
    .max(64)
    .nullable()
    .describe('The project it moves into; null for the global list'),
});

export const McpServerAddToProjectRequestSchema = z.strictObject({
  projectId: z
    .string()
    .min(1)
    .max(64)
    .describe('The project that gets a server of its own'),
  keepKeys: z
    .boolean()
    .describe('Give the copy the same stored keys; a sign-in is never copied'),
});

export const McpServerEnabledRequestSchema = z.strictObject({
  enabled: z.boolean(),
});

const SecretValuesSchema = z.record(
  z.string().min(1).max(128),
  z.string().min(1).max(4096),
);

export const McpServerSecretsRequestSchema = z.strictObject({
  env: SecretValuesSchema.optional(),
  headers: SecretValuesSchema.optional(),
});

/** One CLI copy a registry server stands for, as a CLI names it. */
export const McpCopyRefSchema = McpMovedFromSchema.pick({
  cli: true,
  profile: true,
  scope: true,
  folder: true,
  name: true,
});
export type McpCopyRef = z.infer<typeof McpCopyRefSchema>;

export const McpServerCopyRequestSchema = z.strictObject({
  copy: McpCopyRefSchema,
  on: z
    .boolean()
    .nullable()
    .describe(
      "Whether the CLI keeps loading the copy on Geniro's turns; null forgets that it is this server's copy",
    ),
});

export const McpMatchingCopiesRequestSchema = z.strictObject({
  profiles: CliProfileDirsSchema,
  kind: z.enum(MCP_SERVER_KINDS),
  url: z.string().max(2048).optional(),
  command: z.string().max(4096).optional(),
  args: z.array(z.string().max(4096)).max(200).optional(),
});

export const McpMatchingCopiesSchema = z.object({
  copies: z
    .array(McpDiscoveredSourceSchema)
    .describe(
      "The CLI copies of this URL or command line; `ticked` is each CLI's default profile",
    ),
});
export type McpMatchingCopies = z.infer<typeof McpMatchingCopiesSchema>;

export const McpSignInStartSchema = z.object({
  signInId: z.string().nullable(),
  authorizeUrl: z
    .string()
    .nullable()
    .describe("The authorization server's page, opened in the user's browser"),
  redirectUri: z.string().describe('The return address Geniro registered'),
  clientRequired: z
    .string()
    .nullable()
    .describe(
      'Why a client id must be entered by hand first; null when sign-in started',
    ),
});
export type McpSignInStart = z.infer<typeof McpSignInStartSchema>;

export const MCP_SIGN_IN_STATES = [
  'waiting',
  'done',
  'failed',
  'expired',
] as const;

export const McpSignInStateSchema = z.object({
  signInId: z.string(),
  state: z.enum(MCP_SIGN_IN_STATES),
  error: z.string().nullable(),
  problem: z
    .enum(MCP_SIGN_IN_PROBLEMS)
    .nullable()
    .describe(
      'Why a failed sign-in failed, when a different next step helps: `client` — the provider refused Geniro as a client, so a client ID registered by hand may help; `keychain` — the sign-in could not be saved to the macOS Keychain. Null otherwise',
    ),
});
export type McpSignInState = z.infer<typeof McpSignInStateSchema>;

export const McpOAuthClientRequestSchema = z.strictObject({
  clientId: z.string().trim().min(1).max(2048),
  clientSecret: z.string().min(1).max(4096).nullable().optional(),
});

export const McpOAuthCallbackQuerySchema = z.object({
  state: z.string().max(256).optional(),
  code: z.string().max(4096).optional(),
  error: z.string().max(256).optional(),
  error_description: z.string().max(1024).optional(),
  iss: z.string().max(2048).optional(),
});

/** The DI token of the command runner the Keychain writes go through. */
export const MCP_REGISTRY_COMMAND_RUNNER = Symbol(
  'MCP_REGISTRY_COMMAND_RUNNER',
);

export type { CliProfileDirs };

const AccountConnectionWireSchema = z
  .object({
    name: z.string().describe('As the agent app names it; what a switch sends'),
    label: z.string().describe('The same name without the account before it'),
    off: z.boolean().describe('Switched off by itself for every agent'),
    status: AgentMcpServerWireSchema.shape.status,
    detail: AgentMcpServerWireSchema.shape.detail,
  })
  .meta({ id: 'AccountConnection' });

const AccountConnectionGroupSchema = z
  .object({
    agent: AgentKindSchema,
    account: z.string().describe('The account in the user’s words'),
    single: z
      .boolean()
      .describe(
        'The account’s connections share one switch, so there is one entry and no switch for all',
      ),
    allOff: z
      .boolean()
      .describe(
        'Every connection is off for every agent, one connected later included',
      ),
    connections: z.array(AccountConnectionWireSchema),
    read: z
      .boolean()
      .describe(
        'Whether a turn or a listing has said what is connected; false, the list may miss some',
      ),
    pending: z
      .boolean()
      .describe('The agent app is still being asked; ask again'),
    unavailableReason: z
      .string()
      .nullable()
      .describe('Why the agent app could not list its connections; else null'),
  })
  .meta({ id: 'AccountConnectionGroup' });
export type AccountConnectionGroup = z.infer<
  typeof AccountConnectionGroupSchema
>;

export const AccountConnectionsSchema = z.object({
  unreadable: z
    .boolean()
    .describe(
      'The record of what is off cannot be read, so every one is off until a switch writes a new one',
    ),
  accounts: z
    .array(AccountConnectionGroupSchema)
    .describe(
      'One entry per installed agent app whose account brings connections Geniro can keep off',
    ),
  notSwitchable: z
    .array(z.string())
    .describe(
      'Installed agent apps, by name, whose own connections Geniro can neither list nor switch off',
    ),
});
export type AccountConnectionsList = z.infer<typeof AccountConnectionsSchema>;

export const AccountConnectionsQuerySchema = z.object({
  refresh: z
    .stringbool()
    .optional()
    .describe('Ask the agent apps, which starts the user’s own servers'),
});

export const AccountConnectionSwitchSchema = z.strictObject({
  agent: AgentKindSchema,
  name: z
    .string()
    .min(1)
    .max(300)
    .nullable()
    .describe('One connection by its `name`; null for all of the account’s'),
  off: z.boolean(),
});

export interface McpRegistryChangedEvent {
  /** `global` or the project id whose list changed; null for many. */
  scope: string | null;
  /** `checked`: only a connection's outcome moved, so what the CLIs hold reads the same; `changed`: anything else. */
  reason: 'changed' | 'checked';
}

/** Where an agent's MCP tool call points: Geniro's global list or a project's. */
export interface McpAgentPlaceArgs {
  name: string;
  scope?: 'global' | 'project';
  /** A project named by id; absent means the run's own. */
  project?: string;
}

/** `save_mcp_server`'s arguments, read by its tool. Secret values never pass through an agent. */
export interface McpAgentSaveArgs extends McpAgentPlaceArgs {
  command?: string;
  args?: string[];
  /** Settings written into the file; a value that looks like a key is refused. */
  env?: Record<string, string>;
  /** Env names whose values the user types on the Connections page, kept in the Keychain. */
  secretEnv?: string[];
  url?: string;
  transport?: McpTransport;
  /** Headers written into the file with their values; a value that looks like a key is refused. */
  headers?: Record<string, string>;
  /** Header names whose values the user types on the Connections page, kept in the Keychain. */
  secretHeaders?: string[];
  auth?: (typeof MCP_AUTH_KINDS)[number];
  enabled?: boolean;
}

/** `switch_mcp_server`'s arguments. */
export interface McpAgentSwitchArgs extends McpAgentPlaceArgs {
  on: boolean;
  /** `everywhere`: the server's own switch; `project`: a global server in one project. */
  where: 'everywhere' | 'project';
}

/** One server `move_mcp_servers` moves from the CLIs, by the `key` `read_mcp_servers` gave it. */
export interface McpAgentMoveItem {
  key: string;
  name?: string;
  to?: 'global' | 'project';
  project?: string;
}

export interface McpAgentMoveArgs {
  servers: McpAgentMoveItem[];
}

export interface McpAgentReadArgs {
  project?: string;
  includeCli?: boolean;
}

/** A refusal an agent's call is answered with, by code. */
export interface McpAgentRefusal {
  ok: false;
  code: string;
  message: string;
}

/** The answer a move card's ticked Copy keys press sends with its verdict. */
export const MCP_MOVE_COPY_KEYS_ANSWER = 'copy-keys';

/**
 * Which connection of a command server one agent's call was served by, and
 * whether it is not the one that agent's previous call was: the process was
 * started again, so whatever it held — a browser's page and its refs — is gone.
 */
export interface McpSessionReading {
  generation: number;
  changed: boolean;
}
