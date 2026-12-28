import { asArray, asRecord, asString } from '../../../utils/json-util';
import type {
  AgentStepServerReading,
  AgentStepServersInput,
  AgentStepToolMark,
} from '../../adapter.types';
import {
  CLAUDE_MCP_STATUS_CONNECTED,
  CLAUDE_MCP_STATUS_PENDING,
  CLAUDE_MCP_STATUS_ROWS_KEY,
  CLAUDE_STEP_ANSWER_TOOL,
  CLAUDE_STEP_MISSING_AFTER_MS,
  CLAUDE_STEP_POLL_MS,
  CLAUDE_STEP_SERVERS_LIMIT_MS,
} from '../claude.const';
import { mcpStatusRequestLine } from './claude-mcp-ready.utils';

const REQUEST_ID = 'geniro-step';
const NEEDS_AUTH = 'needs-auth';

function markOf(annotations: unknown): AgentStepToolMark {
  const marks = asRecord(annotations);
  return marks?.destructive === true
    ? 'changes'
    : marks?.readOnly === true
      ? 'reads'
      : 'unmarked';
}

function readingOf(name: string, row: Record<string, unknown> | undefined) {
  const status = asString(row?.status);
  return {
    server: name,
    status:
      row === undefined
        ? 'missing'
        : status === CLAUDE_MCP_STATUS_CONNECTED
          ? 'connected'
          : status === NEEDS_AUTH
            ? 'needs_sign_in'
            : 'unavailable',
    address: asString(asRecord(row?.config)?.url) || null,
    tools: asArray(row?.tools).flatMap((entry) => {
      const tool = asRecord(entry);
      const toolName = asString(tool?.name);
      return toolName
        ? [{ name: toolName, mark: markOf(tool?.annotations) }]
        : [];
    }),
  } as const satisfies AgentStepServerReading;
}

export interface ClaudeStepQuestion {
  /** The user line, sent only once `refusal` finds nothing against the servers. */
  line: string;
  refusal: (servers: readonly AgentStepServerReading[]) => string | null;
  /** The full names of the tools the CLI may offer the model, and must. */
  tools: ReadonlySet<string>;
}

/** Every server a step names, by the names `mcp_status` gives them. */
export function stepServerNames({
  own,
  gateway,
}: AgentStepServersInput): string[] {
  return [
    ...own.map(({ name }) => name),
    ...gateway.map(({ serverName }) => serverName),
  ];
}

/**
 * The stream-json dialogue of one step: `mcp_status` until the named servers
 * have settled, then the question, if there is one and nothing speaks against
 * it, then its `result` line. The CLI's own `init` line is held against the
 * tools the step allows, so a build that stopped honouring the flags is cut
 * off before a model answer can call anything.
 */
export class ClaudeStepDialogue {
  servers: AgentStepServerReading[] | null = null;
  /** Why the servers sent no question. */
  refused: string | null = null;
  asked = false;
  /** What the CLI offered the model against the step's list, or null. */
  otherTools: string | null = null;
  private offeredRead = false;
  result: Record<string, unknown> | null = null;
  done = false;
  private write: ((frame: string) => void) | null = null;
  private readUpTo = 0;
  private startedAt = 0;
  private answeredAt: number | null = null;

  constructor(
    private readonly expected: readonly string[],
    private readonly question: ClaudeStepQuestion | null,
    private readonly now: () => number = Date.now,
  ) {}

  open(write: (frame: string) => void): void {
    this.write = write;
    this.startedAt = this.now();
    this.poll();
  }

  /** Takes the output so far; whole new lines are read once. */
  take(stdout: string): void {
    for (
      let end = stdout.indexOf('\n', this.readUpTo);
      end !== -1 && !this.done;
      end = stdout.indexOf('\n', this.readUpTo)
    ) {
      const line = stdout.slice(this.readUpTo, end).trim();
      this.readUpTo = end + 1;
      if (line.startsWith('{')) {
        this.takeLine(line);
      }
    }
  }

  private takeLine(line: string): void {
    let row: Record<string, unknown> | null;
    try {
      row = asRecord(JSON.parse(line));
    } catch {
      return;
    }
    if (row?.type === 'control_response' && !this.asked) {
      this.takeStatus(asRecord(row.response));
    } else if (row?.type === 'system' && row.subtype === 'init') {
      this.takeInit(asArray(row.tools).map(asString));
    } else if (
      !this.offeredRead &&
      (row?.type === 'assistant' ||
        (row?.type === 'result' && row.is_error !== true))
    ) {
      this.otherTools = 'it did not say which tools it offered';
      this.done = true;
    } else if (row?.type === 'result' && this.asked) {
      this.result = row;
      this.done = true;
    }
  }

  private takeStatus(reply: Record<string, unknown> | null): void {
    const rows = asRecord(reply?.response)?.[CLAUDE_MCP_STATUS_ROWS_KEY];
    if (reply?.subtype !== 'success' || !Array.isArray(rows)) {
      this.done = true;
      return;
    }
    const now = this.now();
    this.answeredAt ??= now;
    const byName = new Map(
      rows.flatMap((entry) => {
        const row = asRecord(entry);
        const name = asString(row?.name);
        return row === null || !name ? [] : [[name, row] as const];
      }),
    );
    const waiting = this.expected.some((name) => {
      const row = byName.get(name);
      return row === undefined
        ? now - this.answeredAt! < CLAUDE_STEP_MISSING_AFTER_MS
        : row.status === CLAUDE_MCP_STATUS_PENDING;
    });
    if (waiting && now - this.startedAt < CLAUDE_STEP_SERVERS_LIMIT_MS) {
      setTimeout(() => this.poll(), CLAUDE_STEP_POLL_MS).unref();
      return;
    }
    this.servers = this.expected.map((name) =>
      readingOf(name, byName.get(name)),
    );
    if (this.question === null) {
      this.done = true;
      return;
    }
    this.refused = this.question.refusal(this.servers);
    if (this.refused !== null) {
      this.done = true;
      return;
    }
    this.asked = true;
    this.write?.(this.question.line);
  }

  private takeInit(offered: readonly (string | null)[]): void {
    const allowed = this.question?.tools;
    if (allowed === undefined) {
      return;
    }
    this.offeredRead = true;
    const extra = offered.filter(
      (tool) =>
        tool !== null && tool !== CLAUDE_STEP_ANSWER_TOOL && !allowed.has(tool),
    );
    const absent = [...allowed].filter((tool) => !offered.includes(tool));
    if (extra.length > 0 || absent.length > 0) {
      this.otherTools =
        extra.length > 0
          ? `it offered ${extra.slice(0, 3).join(', ')}`
          : `it did not offer ${absent.slice(0, 3).join(', ')}`;
      this.done = true;
    }
  }

  private poll(): void {
    if (!this.done && !this.asked) {
      this.write?.(mcpStatusRequestLine(REQUEST_ID));
    }
  }
}
