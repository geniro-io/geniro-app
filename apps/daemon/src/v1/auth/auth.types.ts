import { z } from 'zod';

import { LOOPBACK_HOSTS } from '../machines/utils/browser-return';
import { AgentKindSchema } from '../runs/runs.types';

/**
 * How long a daemon-run sign-in may stay open before the group is reaped.
 *
 * Generous on purpose: the whole point is that the user leaves for a browser,
 * signs in, and comes back. Five minutes is long enough for a password manager
 * and a 2FA prompt, and short enough that a forgotten flow does not hold a
 * detached child until the app quits.
 */
export const LOGIN_TIMEOUT_MS = 5 * 60_000;

/**
 * How long a sign-in that has ENDED stays readable by id, after which it is
 * forgotten.
 *
 * The renderer polls a sign-in's status while it runs and reads the verdict
 * within a poll or two of it landing, so this only has to outlast that — and a
 * window left open in the background. Without any bound every sign-in, with
 * its whole captured transcript, was kept for the life of the daemon.
 */
export const SETTLED_LOGIN_RETENTION_MS = 10 * 60_000;

/**
 * How much of a sign-in's output is kept to be read, from its END.
 *
 * Everything worth reading is recent — the URL is taken the moment it is
 * printed, and the code prompt and the progress line are about NOW — so a
 * bounded tail answers every question the buffer is asked, and each read of it
 * costs at most this much however long the CLI goes on printing. The whole
 * transcript was kept and re-scanned on every chunk, which is quadratic in a
 * chatty CLI's output.
 */
export const LOGIN_OUTPUT_TAIL_CHARS = 64 * 1024;

/**
 * How long starting a sign-in waits for the CLI to print its URL before
 * answering anyway. Only a plain `waiting` sign-in waits: a code prompt or an
 * ended run is already something to show.
 */
export const URL_WAIT_MS = 4_000;
/** The same for a browser elsewhere: nothing can be shown before the page is known. */
export const PAGE_WAIT_MS = 15_000;
/** How long a CLI may take over what the browser brought back. */
export const RETURN_TIMEOUT_MS = 30_000;

/**
 * Where a sign-in the daemon is running has got to.
 *
 * - `waiting` — the CLI is up and the browser round-trip has not finished.
 * - `needs_code` — the CLI has reached the point where a pasted code would be
 *   accepted (`AdapterConfig.auth.loginCodePromptMarkers`). Only claude reaches
 *   this; cursor polls to completion.
 * - `verifying` — a SERVER sign-in's CLI exited cleanly and geniro is waiting to
 *   SEE the server connected: it re-checks the server until it is, because a
 *   CLI can exit before the user has authorized in the browser (claude's
 *   claude.ai connectors exit ~1s after opening it).
 * - `succeeded` / `failed` — over. For a server sign-in `succeeded` means geniro
 *   saw the server connected, and `failed` that the CLI said it did not
 *   complete or the server never connected in time. For an ACCOUNT sign-in
 *   neither asserts the user is signed in: only the CLI's own status probe can
 *   say that, and the renderer re-asks it — `succeeded` means "the command
 *   completed cleanly", the only claim an exit code supports.
 * - `cancelled` — the caller gave up, or the deadline reaped the group.
 */
export const LoginStatusSchema = z.enum([
  'waiting',
  'needs_code',
  'verifying',
  'succeeded',
  'failed',
  'cancelled',
]);
export type LoginStatus = z.infer<typeof LoginStatusSchema>;

/**
 * One in-flight (or just-finished) sign-in.
 *
 * `url` is the sign-in link the CLI printed. Both CLIs open the browser
 * themselves, so this is a FALLBACK rather than the mechanism — for the run
 * where the browser did not open, or opened in the wrong profile. It is
 * surfaced, never auto-opened a second time: two browser tabs for one flow, one
 * of them with a stale challenge, is worse than none.
 *
 * Deliberately carries NO `.meta({ id })`, and neither does {@link
 * LogoutResultSchema}: both are the ROOT of a response DTO
 * (`LoginSessionDto` / `LogoutResultDto`), and nestjs-zod then names the DTO's
 * own component after the zod id AND registers the id's component under that
 * same name — two different bodies under one name. nestjs-zod 5.5 throws on
 * that (`[cleanupOpenApiDoc] Found multiple schemas with name
 * \`LogoutResult_Output\``) and the daemon never finishes booting, which is
 * how a shipped release lost its whole API. An id belongs on the nested and
 * shared schemas only — `AgentKindSchema` below still has one.
 */
export const LoginSessionSchema = z.object({
  id: z.string(),
  agent: AgentKindSchema,
  status: LoginStatusSchema,
  /** The sign-in URL the CLI printed, or null before it has printed one. */
  url: z.string().nullable(),
  /**
   * What to show the user about this attempt — the CLI's own last meaningful
   * line, the code to type on the sign-in page, or the reason it failed. Never
   * the raw output: a sign-in's stdout is the one place a token could appear.
   */
  message: z.string().nullable(),
  returnsTo: z
    .object({
      host: z.enum(LOOPBACK_HOSTS),
      port: z.number().int().min(1).max(65_535),
      path: z.string().startsWith('/'),
    })
    .optional()
    .describe(
      'Where the page sends the browser back to on the computer the CLI runs on, for a sign-in whose browser is on another one',
    ),
  overtakenBy: z
    .enum(['keychain', 'signed-in'])
    .optional()
    .describe(
      'What was learned of the account since an account sign-in ended, which its outcome no longer answers for: macOS withholds the saved login (the sign-in then reads failed, for that reason), or the account works again. Absent while the outcome stands',
    ),
});
export type LoginSession = z.infer<typeof LoginSessionSchema>;

/** The answer to a sign-out, which is over as soon as the CLI exits. */
export const LogoutResultSchema = z.object({
  agent: AgentKindSchema,
  ok: z.boolean(),
  /** Why it could not be done here, or null on success. */
  unavailableReason: z.string().nullable(),
});
export type LogoutResult = z.infer<typeof LogoutResultSchema>;

/** The most accounts one ask about needed sign-ins may name: a team's members and their pools. */
export const NEEDED_SIGN_INS_MAX_ACCOUNTS = 64;

/** An agent CLI account: the CLI and the profile folder it keeps its login in, null for its default. */
export const CliAccountSchema = z
  .object({
    agent: AgentKindSchema,
    configDir: z.string().min(1).nullable(),
  })
  .meta({ id: 'CliAccount' });

/** An account known signed out now. */
export const NeededAccountSchema = CliAccountSchema.extend({
  /**
   * macOS refuses to hand the CLI its saved login (Keychain), so signing in
   * again cannot help and the account is probably still signed in.
   */
  loginUnreadable: z.boolean(),
}).meta({ id: 'NeededAccount' });

/** A CLI's own MCP server whose last listing under an account said it needs a sign-in. */
export const NeededMcpSignInSchema = z
  .object({
    agent: AgentKindSchema,
    configDir: z.string().nullable(),
    server: z.string(),
  })
  .meta({ id: 'NeededMcpSignIn' });
export type NeededMcpSignIn = z.infer<typeof NeededMcpSignInSchema>;

export const NeededSignInsQuerySchema = z.object({
  accounts: z.array(CliAccountSchema).max(NEEDED_SIGN_INS_MAX_ACCOUNTS),
});
export type NeededSignInsQuery = z.infer<typeof NeededSignInsQuerySchema>;

/**
 * Of the accounts asked about, the ones known signed out now (a turn refused
 * for a lapsed login, or the desktop window's reading), and the CLI MCP
 * servers their last listing says need a sign-in. Read from what is already
 * known: nothing is probed and no server is started.
 */
export const NeededSignInsSchema = z.object({
  accounts: z.array(NeededAccountSchema),
  working: z
    .array(CliAccountSchema)
    .describe(
      'The asked accounts known signed in now; one in neither list is not known',
    ),
  mcpServers: z.array(NeededMcpSignInSchema),
});
export type NeededSignIns = z.infer<typeof NeededSignInsSchema>;

/** The most accounts one reading of the CLIs may name. */
export const ACCOUNT_READINGS_MAX = 500;

/** What one account's CLI said of its login; `unknown` when nobody could tell. */
export const AccountReadingSchema = CliAccountSchema.extend({
  login: z.enum(['signed-in', 'signed-out', 'unreadable', 'unknown']),
}).meta({ id: 'AccountReading' });

/**
 * Every account of the CLIs installed on this Mac, as the app's one detection
 * of them read it.
 *
 * TWIN PARSER: `accountReadingsOf` in `apps/ui/src/main/account-readings-push.ts`.
 */
export const AccountReadingsSchema = z.object({
  at: z
    .number()
    .int()
    .describe('When the reading began, in epoch ms; newer evidence stands'),
  accounts: z.array(AccountReadingSchema).max(ACCOUNT_READINGS_MAX),
});

/** What the daemon knows of each account a reading named, that reading taken in. */
export const KnownAccountsSchema = z.object({
  accounts: z.array(AccountReadingSchema),
});
export type KnownAccounts = z.infer<typeof KnownAccountsSchema>;

/** One account's saved login asked for again, on the user's Re-check. */
export const SavedLoginCheckSchema = z.object({ loginUnreadable: z.boolean() });
export type SavedLoginCheck = z.infer<typeof SavedLoginCheckSchema>;
