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

/** Re-check on a signed-in account that has Grok Build access. */
const RECHECK = 're-check on a signed-in account with Grok Build access';

export const GROK_UNPROVEN = (what: string): string =>
  `not measured on grok 2.0.9: ${what} — ${RECHECK}`;

export const GROK_SHELL_DETACH_REASON = GROK_UNPROVEN(
  'whether a backgrounded command is reported as running or as finished',
);
export const GROK_SHELL_WAIT_REASON = GROK_UNPROVEN(
  'whether a wait on a detached command sends frames',
);
export const GROK_SHELL_LATE_END_REASON = GROK_UNPROVEN(
  'whether the agent is told of a command that ends after its turn',
);
export const GROK_SUBAGENTS_REASON = GROK_UNPROVEN(
  'the x.ai/subagent/* notifications are not read, so delegates are not reported',
);
export const GROK_SUBAGENT_STEPS_REASON = GROK_UNPROVEN(
  'what a sub-agent did is not carried on a frame geniro reads',
);
export const GROK_QUESTION_TOOL_REASON =
  'geniro switches grok’s own question card off (GROK_ASK_USER_QUESTION=0) because it cannot render one; the agent asks through geniro’s ask_user_question or in plain text';
export const GROK_QUESTION_DEFERRED_REASON = GROK_UNPROVEN(
  'how long grok holds one MCP tools/call open, so a question is answered at once and the reply arrives as the next message',
);
export const GROK_TOOL_CALL_UNGATED_REASON =
  'in Auto review grok’s own reviewer approves routine tool calls, which can include a call of geniro’s own tools without asking you';
export const GROK_AUTO_COMPACT_REASON = GROK_UNPROVEN(
  'no auto-compaction window control is documented for the agent server',
);
export const GROK_ONE_SHOT_REASON =
  'geniro drives grok through ACP sessions only and keeps no one-off print-mode turn for it';
export const GROK_PROMPT_CACHE_REASON =
  'grok reports no prompt-cache lifetime, so there is no expiry to warm the cache ahead of';
export const GROK_CONTEXT_WINDOWS_REASON = GROK_UNPROVEN(
  'no context-window setting is among the session’s config options',
);
export const GROK_MCP_LISTING_REASON =
  'geniro does not read grok’s own MCP configuration or its mcp list output';
export const GROK_MCP_TOGGLE_REASON =
  'geniro does not edit grok’s own MCP configuration';
export const GROK_MCP_ALLOW_LIST_REASON = 'this CLI has no per-turn allow list';
export const GROK_MCP_LOGIN_REASON =
  'geniro does not drive grok’s own MCP sign-in';
export const GROK_MCP_APPROVE_REASON =
  'geniro does not edit grok’s own MCP configuration';
export const GROK_MCP_USER_DISABLED_REASON =
  'switched off in grok’s own configuration, which geniro cannot undo';
export const GROK_USER_INSTRUCTIONS_REASON = GROK_UNPROVEN(
  'which file grok reads as the user’s standing instructions',
);
export const GROK_REPO_INSTRUCTIONS_REASON = GROK_UNPROVEN(
  'which of a repository’s files a session starts with',
);
export const GROK_USAGE_REASON = GROK_UNPROVEN(
  'no usage_update frame has been seen, and grok usage <session> --json is not read',
);
export const GROK_LIST_PRICE_REASON = GROK_UNPROVEN(
  'which catalog prices grok’s model ids',
);
export const GROK_BREAKDOWN_REASON = GROK_UNPROVEN(
  'the per-category context breakdown has no confirmed source',
);
export const GROK_PLAN_LIMITS_REASON = GROK_UNPROVEN(
  'grok usage --json is not read',
);
export const GROK_HANDOFF_REASON = GROK_UNPROVEN(
  'how grok’s session folders are encoded, so a conversation cannot be reopened in a terminal from here',
);
export const GROK_SESSION_SEARCH_REASON =
  'grok searches conversation titles and folders only — it does not offer what was said inside them.';
export const GROK_SESSION_CARRY_REASON = GROK_UNPROVEN(
  'continuing a conversation under a second account',
);

export const GROK_COMPACT_PROMPT =
  'Summarise this entire conversation so far. Write the summary as the handover notes a fresh agent would need to carry the work on with nothing else to go on: what was asked, what was decided and why, what has been done, which files and commands matter, and what is still open. Prefer specifics — names, paths, versions, measurements — over description. Reply with the summary alone.';

/** The sentence a prompt gets back on an account without Grok Build access (recorded live, grok 2.0.9), as the driver renders it. */
export const GROK_ENTITLEMENT_REFUSAL =
  "acp prompt failed: Permission Denied: Grok Build isn't available for this account yet.";
