import type { AgentVersionService } from '../../services/agent-version.service';
import type { ModelVocabularyStore } from '../../services/model-vocabulary.store';
import type { ApprovalProbeStatus } from '../adapter.types';
import type { AgentAdapterOptions } from '../agent-adapter';
import type {
  ClaudeMachineLogin,
  SetupTokenRunner,
} from './claude-machine-login';

/**
 * The types that are `claude`'s alone.
 *
 * Anything a SECOND adapter could hold lives in `adapters/adapter.types.ts`;
 * what sits here is shaped by this one CLI — its option bag, the content-block
 * shape its stream-json stdin takes, the projection of its own question tool's
 * payload, and the shapes of its permission-mode probe.
 */

/** Claude-specific constructor options (the bag stays a test seam). */
export interface ClaudeAdapterOptions extends AgentAdapterOptions {
  /** Makes the sign-in a Mac hands to its machines; absent outside the daemon. */
  login?: (runSetupToken: SetupTokenRunner) => ClaudeMachineLogin;
  /**
   * Directory for private MCP config and instruction files (the daemon passes
   * its userData tmp dir); falls back to the OS tmpdir for standalone/spec use.
   */
  mcpConfigDir?: string;
  /** Home dir holding `.claude.json` (test seam); defaults to the real one. */
  homeDir?: string;
  /**
   * Whether a session's first prompt waits for the CLI's MCP servers to finish
   * dialling (`ClaudeTurnDriver.awaitPromptReady`). Defaults to ON — the wait
   * is the fix, and turning it off restores the defect.
   *
   * A test seam, and one with a narrow purpose: the gate makes the opening
   * write ASYNCHRONOUS, so a spec about argv or about what lands on stdin
   * would otherwise have to answer a whole `mcp_status` conversation before it
   * could observe a single byte. Those specs set it false and assert what they
   * are about; the gate has its own specs (`claude-turn.driver.spec.ts`) and
   * the seam that carries it has its own (`spawn-cli.session.spec.ts`).
   */
  waitForMcpServers?: boolean;
  /** Where the probe's settled verdict is cached across launches. */
  modeProbeCachePath?: string;
  /**
   * Where each session's running cost totals survive a daemon restart — see
   * `ClaudeCostTotalsFile`. Absent, they are kept in memory only.
   */
  costTotalsPath?: string;
  /** A replacement probe for specs — the verdict a test wants to decide on. */
  modeProbe?: ClaudeModeProbe;
  /**
   * Where `resolveModel`'s answers survive a daemon restart. Absent, each
   * launch asks the CLI once per profile.
   */
  vocabularyStore?: ModelVocabularyStore;
}

/** One Messages-API image content block, as claude's stream-json input takes it. */
export interface ClaudeImageBlock {
  type: 'image';
  source: { type: 'base64'; media_type: string; data: string };
}

// ── The permission-mode probe ─────────────────────────────────────────────

/** The permission modes whose headless support is empirical, not assumed. */
export type ClaudeProbedMode = 'acceptEdits' | 'plan';

/**
 * Whether the installed claude accepts the probed `--permission-mode` values
 * headlessly. Keyed by `claude --version`: a binary upgrade re-probes without a
 * daemon restart, and only a genuine pass/fail verdict is disk-cached
 * (`unknown` — timeout, spawn error — stays memory-only).
 */
export interface ClaudeModesVerdict {
  acceptEdits: ApprovalProbeStatus;
  plan: ApprovalProbeStatus;
  /** The `claude --version` line the verdict is keyed by. */
  version: string | null;
  /** Epoch ms of the probe that produced this verdict. */
  probedAt: number | null;
  /** One line for the degrade system item / builder warning. */
  reason: string | null;
}

/** The probe as the adapter uses it — the seam a spec replaces. */
export interface ClaudeModeProbe {
  /** The current verdict without probing — all-`unknown` until one ran. */
  capability(): ClaudeModesVerdict;
  /** The current verdict, pre-warming an unprobed one in the background. */
  wireCapability(): ClaudeModesVerdict;
  /** The settled verdict for the installed binary, probing at most once. */
  ensureVerdict(): Promise<ClaudeModesVerdict>;
}

export interface ClaudeProbeOptions {
  /** Temp workspaces root (test seam); default `<userData>/claude-probe`. */
  probeRootDir?: string;
  /** Verdict cache file (test seam); default `<userData>/claude-probe.json`. */
  cachePath?: string;
  turnTimeoutMs?: number;
  /** Replacement version resolver for tests. */
  resolveVersionFn?: AgentVersionService['resolve'];
}
