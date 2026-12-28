/** argv of the ACP server: one process per conversation, no shared leader process. */
export const GROK_ACP_ARGS: readonly string[] = [
  'agent',
  '--no-leader',
  'stdio',
];

export const GROK_ACP_CLIENT_NAME = 'geniro';

export const GROK_AUTOUPDATER_ENV = 'GROK_DISABLE_AUTOUPDATER';

/** The documented switch (config reference, `features.ask_user_question`): off, grok asks in plain text instead of a card geniro cannot render. */
export const GROK_ASK_USER_QUESTION_ENV = 'GROK_ASK_USER_QUESTION';

export const GROK_CONFIG_DIR_ENV = 'GROK_HOME';

export const GROK_CREDENTIAL_ENV_KEYS: readonly string[] = [
  'XAI_API_KEY',
  'GROK_CODE_XAI_API_KEY',
  'GROK_BUILD_API_KEY',
  'GROK_BUILD_AUTH_TOKEN',
  'GROK_BUILD_AUTH_TOKEN_FILE',
  'GROK_BUILD_SERVICE_ACCOUNT_KEY',
];

/** The agent mode id grok declares for read-only planning (`default`, `plan`, `ask`). */
export const GROK_PLAN_MODE_ID = 'plan';

/** `session/new` and `session/load` `_meta` keys that set the session's approval posture. */
export const GROK_YOLO_META_KEY = 'yoloMode';
export const GROK_AUTO_REVIEW_META_KEY = 'autoMode';

export const GROK_EFFORT_CONFIG_ID = 'reasoning_effort';
export const GROK_EFFORT_CONFIG_CATEGORY = 'thought_level';

export const GROK_MODEL_PROBE_TIMEOUT_MS = 30_000;
export const GROK_SESSION_LIST_TIMEOUT_MS = 20_000;
export const GROK_SESSION_LOAD_TIMEOUT_MS = 60_000;
export const GROK_HANDSHAKE_PROBE_TTL_MS = 10 * 60_000;

/** `grok --version`: `grok 2.0.9 (a1b2c3d, public 2.0.9) [unified]`. */
export const GROK_VERSION_PATTERN =
  /^grok\s+(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)(?:\s|$)/;

export const GROK_SIGNED_OUT_REASON = 'Authentication required';

/** A feature Grok Build's documentation gives nothing to build on, so it stays off. */
const NO_DOCUMENTED_SOURCE = (what: string): string =>
  `Grok Build's documentation describes no source for ${what}`;

export const GROK_SHELL_DETACH_REASON = NO_DOCUMENTED_SOURCE(
  'whether a backgrounded command is reported as still running, so Geniro finds detached commands from the process tree',
);
export const GROK_SHELL_WAIT_REASON = NO_DOCUMENTED_SOURCE(
  'frames sent while the agent waits on a background command',
);
export const GROK_SUBAGENT_STEPS_REASON = NO_DOCUMENTED_SOURCE(
  "a sub-agent's own steps on the agent's stdio",
);
export const GROK_QUESTION_TOOL_REASON =
  'Geniro switches Grok’s own question card off (GROK_ASK_USER_QUESTION=0) because the documentation gives no shape for it; the agent asks through Geniro’s ask_user_question';
export const GROK_QUESTION_DEFERRED_REASON = NO_DOCUMENTED_SOURCE(
  'how long Grok holds one MCP tools/call open, so a question is answered at once and the reply arrives as the next message',
);
export const GROK_TOOL_CALL_UNGATED_REASON =
  'in Auto review Grok’s own reviewer approves routine tool calls, which can include a call of Geniro’s own tools without asking you';
/**
 * grok's own `/always-approve on|off` (in `available_commands_update`, seen live
 * on 2.0.25: "Toggle always-approve mode (skip all permission prompts)") stops
 * grok asking before tool calls, under any approval mode the chat is in.
 */
export const GROK_ALWAYS_APPROVE_COMMAND = 'always-approve';
export const GROK_ALWAYS_APPROVE_REASON =
  'Geniro sets Grok’s approval mode, so /always-approve is not passed to Grok. Change the mode with Geniro’s approval chip instead.';
export const GROK_AUTO_COMPACT_REASON = NO_DOCUMENTED_SOURCE(
  'an auto-compaction window control on the agent server',
);
export const GROK_ONE_SHOT_REASON =
  'Geniro drives Grok through ACP sessions only and keeps no one-off print-mode turn for it';
export const GROK_PROMPT_CACHE_REASON =
  'Grok reports no prompt-cache lifetime, so there is no expiry to warm the cache ahead of';
export const GROK_CONTEXT_WINDOWS_REASON = NO_DOCUMENTED_SOURCE(
  'a context-window setting among the session’s config options',
);
export const GROK_MCP_LISTING_REASON =
  'Geniro does not read Grok’s own connections or its mcp list output';
export const GROK_MCP_TOGGLE_REASON =
  'Geniro does not edit Grok’s own connections';
export const GROK_MCP_ALLOW_LIST_REASON =
  'this agent app cannot limit the connections of one agent';
export const GROK_MCP_LOGIN_REASON =
  'Geniro does not sign in to Grok’s own connections';
export const GROK_MCP_APPROVE_REASON =
  'Geniro does not edit Grok’s own connections';
export const GROK_MCP_USER_DISABLED_REASON =
  'switched off in Grok’s own configuration, which Geniro cannot undo';
export const GROK_USER_INSTRUCTIONS_REASON = NO_DOCUMENTED_SOURCE(
  'the one file Grok reads as the user’s standing instructions',
);
export const GROK_REPO_INSTRUCTIONS_REASON = NO_DOCUMENTED_SOURCE(
  'which of a repository’s files a session starts with, in an order Geniro could show',
);
export const GROK_LIST_PRICE_REASON =
  'Grok reports what each conversation cost (grok usage), which this app reads — a public list price would disagree with it';
export const GROK_BREAKDOWN_REASON = NO_DOCUMENTED_SOURCE(
  'the per-category context breakdown',
);
export const GROK_HANDOFF_REASON = NO_DOCUMENTED_SOURCE(
  'reopening an agent-server conversation in Grok’s own terminal',
);
export const GROK_SESSION_SEARCH_REASON =
  'Grok searches conversation titles and folders only — it does not offer what was said inside them.';
export const GROK_SESSION_CARRY_REASON = NO_DOCUMENTED_SOURCE(
  'continuing a conversation under a second account',
);

/** `grok usage <session-id>`: a session's persisted token and cost usage, as JSON. */
export const GROK_USAGE_SUBCOMMAND = 'usage';
/** `grok usage --json`: the plan's usage limit, as JSON. */
export const GROK_USAGE_JSON_FLAG = '--json';
export const GROK_USAGE_TIMEOUT_MS = 20_000;
/** `costUsdTicks` is 10¹⁰ ticks per USD (`grok usage` in the sessions guide), so 10⁸ per cent. */
export const GROK_TICKS_PER_CENT = 1e8;
/** How long a plan-limits answer is reused before `grok usage --json` runs again. */
export const GROK_PLAN_LIMITS_MIN_INTERVAL_MS = 60_000;

/** The tool grok's agent calls to start a sub-agent (`16-subagents.md`). */
export const GROK_SPAWN_SUBAGENT_TOOL = 'spawn_subagent';

export const GROK_COMPACT_PROMPT =
  'Summarise this entire conversation so far. Write the summary as the handover notes a fresh agent would need to carry the work on with nothing else to go on: what was asked, what was decided and why, what has been done, which files and commands matter, and what is still open. Prefer specifics — names, paths, versions, measurements — over description. Reply with the summary alone.';

/** The part of grok's refusal of an account without Grok Build access that identifies it (recorded live, grok 2.0.9). */
export const GROK_ENTITLEMENT_REFUSAL = "isn't available for this account";

export const GROK_ENTITLEMENT_HINT =
  'An admin of your Cursor team has to unify the team with Grok Build first. Until then, use Cursor.';

/** The whole failure a refused prompt ends with — matched exactly as a service refusal. */
export const GROK_ENTITLEMENT_FAILURE = `Grok isn't available for this account yet. ${GROK_ENTITLEMENT_HINT}`;

/**
 * Why a script call under grok is not held to a rule list of grok's own: one
 * approval posture per session, set when it opens. Checked against
 * grok-approval.utils.ts and the session/new reply, which lists modes, models
 * and config options and no rules; grok's own settings under GROK_HOME were not read.
 */
export const GROK_SCRIPT_PERMISSION_RULES_REASON =
  'Geniro reads no permission rules of Grok: Grok takes one approval posture for each session, set when it opens (grok-approval.utils.ts), and its session reply lists no rules; Grok’s own settings under GROK_HOME are not read.';
