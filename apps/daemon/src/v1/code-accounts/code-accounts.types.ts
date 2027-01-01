import { z } from 'zod';

import type {
  ManagedCommandOptions,
  ManagedCommandResult,
} from '../agents/utils/managed-command';

export const GITHUB_HOST = 'github.com';

/** The CLIs that hold the user's GitHub and GitLab logins. */
export const CodeToolNameSchema = z.enum(['gh', 'glab']);
export type CodeToolName = z.infer<typeof CodeToolNameSchema>;

export const CodeToolSchema = z
  .object({
    /** `outdated`: it runs, and is too old for what geniro asks of it. */
    state: z.enum(['ready', 'missing', 'outdated']),
    /** Whether Homebrew is here to install or update it. */
    canInstall: z.boolean(),
    installing: z.boolean(),
    /** Why the last install or update failed; null once one worked or runs. */
    installError: z.string().nullable(),
  })
  .meta({ id: 'CodeTool' });
export type CodeTool = z.infer<typeof CodeToolSchema>;

/** `unread`: the host gave no answer, which is never read as signed out. */
export const CodeAccountStateSchema = z.enum([
  'signed-in',
  'signed-out',
  'unread',
]);
export type CodeAccountState = z.infer<typeof CodeAccountStateSchema>;

export const GithubAccountSchema = z
  .object({
    login: z.string(),
    /** The account `gh` uses in Terminal and for every agent. */
    active: z.boolean(),
    state: CodeAccountStateSchema,
    /** `gh` keeps its login in a file and not in the Keychain, so it cannot be chosen. */
    inFile: z.boolean(),
    /** Whether it may change GitHub Actions files; null when `gh` does not say. */
    workflowScope: z.boolean().nullable(),
  })
  .meta({ id: 'GithubAccount' });
export type GithubAccount = z.infer<typeof GithubAccountSchema>;
/** What `gh auth status` says of one. */
export type ListedGithubAccount = Omit<GithubAccount, 'inFile'>;

export const GitlabServerSchema = z
  .object({
    host: z.string(),
    login: z.string().nullable(),
    state: CodeAccountStateSchema,
  })
  .meta({ id: 'GitlabServer' });
export type GitlabServer = z.infer<typeof GitlabServerSchema>;

/** What `gh` and `glab` know; a null list is one that could not be read. */
export const CodeAccountsSchema = z.object({
  github: z.object({
    tool: CodeToolSchema,
    accounts: z.array(GithubAccountSchema).nullable(),
    /** The account chosen in Settings for projects without one of their own; null leaves it to `gh`. */
    defaultLogin: z.string().nullable(),
    /** That choice is kept and cannot be read: a project without its own account starts nothing until one is chosen again. */
    defaultUnread: z.boolean(),
  }),
  gitlab: z.object({
    tool: CodeToolSchema,
    servers: z.array(GitlabServerSchema).nullable(),
  }),
});
export type CodeAccounts = z.infer<typeof CodeAccountsSchema>;

/** A host as a CLI may be handed it: never one it could read as an option. */
export const CODE_HOST_PATTERN = /^[a-z0-9][a-z0-9.-]*(?::\d{1,5})?$/u;

/** GitHub's own rule for a user name, which also keeps it from reading as an option. */
export const GITHUB_LOGIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]|_(?=[a-z0-9])){0,63}$/iu;

export const GithubLoginSchema = z.string().regex(GITHUB_LOGIN_PATTERN);

const serverSchema = z.string().toLowerCase().regex(CODE_HOST_PATTERN);

export const StartCodeSignInSchema = z.discriminatedUnion('host', [
  z.object({ host: z.literal('github') }),
  z.object({ host: z.literal('gitlab'), server: serverSchema }),
]);
export type StartCodeSignIn = z.infer<typeof StartCodeSignInSchema>;

export const CodeSignOutSchema = z.discriminatedUnion('host', [
  z.object({
    host: z.literal('github'),
    login: GithubLoginSchema,
  }),
  z.object({ host: z.literal('gitlab'), server: serverSchema }),
]);
export type CodeSignOut = z.infer<typeof CodeSignOutSchema>;

/** Read by the route itself, never by the global pipe, whose refusal repeats the value it refuses. */
export const CodeTokenSignInSchema = z.object({
  server: serverSchema,
  token: z.string(),
});
export type CodeTokenSignIn = z.infer<typeof CodeTokenSignInSchema>;

export const CodeSignInSessionSchema = z.object({
  id: z.string(),
  host: z.enum(['github', 'gitlab']),
  /** `github.com`, or the GitLab server's own name. */
  server: z.string(),
  status: z.enum(['waiting', 'done', 'cancelled', 'timed-out', 'failed']),
  /** The one-time code to type on the page at `url`. */
  code: z.string().nullable(),
  url: z.string().nullable(),
  message: z.string().nullable(),
  /** The server gives no code: it is signed in to with an access token. */
  needsToken: z.boolean(),
});
export type CodeSignInSession = z.infer<typeof CodeSignInSessionSchema>;

export const CodeActionResultSchema = z.object({
  ok: z.boolean(),
  message: z.string().nullable(),
});
export type CodeActionResult = z.infer<typeof CodeActionResultSchema>;

/** `owner/name`, as a GitHub address spells it. */
export const GITHUB_REPOSITORY_PATTERN = /^[a-z0-9_-]+\/[a-z0-9._-]+$/iu;

/** `unread`: GitHub gave no answer, which is never read as no access. */
export const CodePushAccessSchema = z.enum(['yes', 'no', 'unread']);
export type CodePushAccess = z.infer<typeof CodePushAccessSchema>;

export const CodeAccessSchema = z.object({
  accounts: z.array(
    z.object({ login: z.string(), push: CodePushAccessSchema }),
  ),
});
export type CodeAccess = z.infer<typeof CodeAccessSchema>;

/** At most this many addresses are asked about in one request. */
export const MAX_RESOLVED_URLS = 500;

/**
 * Whose account Electron main's own `gh` and git act as. `project`: the one
 * the pull request's project uses now, to read it; `merge`: the same, and
 * unknown once no thread is left to name the project. `author`: the one it was
 * opened under, to follow it. A folder is asked about for the card or schedule
 * it works for, whose project the folder may not be.
 */
export const ResolveCodeAccountsSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pull-requests'),
    as: z.enum(['project', 'merge', 'author']),
    urls: z.array(z.string().max(2_000)).max(MAX_RESOLVED_URLS),
  }),
  z.object({
    kind: z.literal('folder'),
    folder: z.string().min(1),
    taskId: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
  }),
]);
export type ResolveCodeAccounts = z.infer<typeof ResolveCodeAccountsSchema>;

/** One account per address asked about, in order; null where it is unknown, and nothing may act. */
export const ResolvedCodeAccountsSchema = z.object({
  accounts: z.array(
    z
      .object({
        login: z.string().nullable(),
        /** Null leaves `gh` as it is in Terminal. */
        env: z.record(z.string(), z.string()).nullable(),
      })
      .nullable(),
  ),
});
export type ResolvedCodeAccounts = z.infer<typeof ResolvedCodeAccountsSchema>;

/** As long as GitHub's one-time code works; GitLab's works for 5 minutes, and `glab` ends with it. */
export const CODE_SIGN_IN_TIMEOUT_MS = 15 * 60_000;

export type CodeCommandRunner = (
  command: Omit<ManagedCommandOptions, 'processes'>,
) => Promise<ManagedCommandResult>;

export const CODE_COMMAND_RUNNER = Symbol('CODE_COMMAND_RUNNER');
