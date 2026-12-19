import { Flag } from 'lucide-react';
import { useState } from 'react';

import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import type { BlockStatus } from './block-shell';
import { isGeniroFlagToolCall } from './geniro-tool';
import {
  recordOf,
  refusalReason,
  resultTextOf,
  textArg,
  toolCallArgsOf,
} from './tool-result-text';
import type { ToolPair } from './transcript-groups';
import { payloadString } from './transcript-payload';

/**
 * TWIN PARSER: the cost and category words of the daemon's `flag_issue` input
 * (`apps/daemon/src/v1/mcp/tools/flag-issue/`).
 */
const FLAG_COSTS = ['work', 'disagreement'] as const;
export type FlagCost = (typeof FLAG_COSTS)[number];

const FLAG_CATEGORIES = [
  'geniro_tool',
  'geniro_instructions',
  'user_instructions',
  'memory',
  'agent',
  'other',
] as const;
export type FlagCategory = (typeof FLAG_CATEGORIES)[number];

const FLAG_SOURCES = [
  'user_file',
  'team',
  'project',
  'repo',
  'host',
  'knowledge',
  'unknown',
] as const;
export type FlagInstructionSource = (typeof FLAG_SOURCES)[number];

const INSTRUCTION_CATEGORIES: readonly FlagCategory[] = [
  'user_instructions',
  'geniro_instructions',
];

const SOURCE_WORDS: Record<FlagInstructionSource, string> = {
  user_file: 'Your instruction file',
  team: 'Team instructions',
  project: 'Project instructions',
  repo: 'Repository guide',
  host: 'Geniro instructions',
  knowledge: 'Knowledge document',
  unknown: 'Instructions, source unknown',
};

const SOURCE_TIP =
  'Named by the agent that raised the flag; Geniro did not check it.';
const UNKNOWN_SOURCE_TIP =
  'The flag names no source with a reference, so whose instructions it concerns is not known.';

const COST_WORDS: Record<FlagCost, string> = {
  work: 'cost work',
  disagreement: 'user disagreed',
};

const CATEGORY_WORDS: Record<FlagCategory, string> = {
  geniro_tool: 'Geniro tool',
  geniro_instructions: 'Geniro instructions',
  user_instructions: 'Your agent instructions',
  memory: 'Memory',
  agent: 'Agent mistake',
  other: 'Other',
};

/** What a flag call said and got back, read off its untyped payloads. */
export interface FlagToolEntry {
  cost: FlagCost | null;
  category: FlagCategory | null;
  source: FlagInstructionSource | null;
  sourceRef: string | null;
  summary: string | null;
  detail: string | null;
  minutesLost: number | null;
  handle: string | null;
  refusal: string | null;
}

/**
 * TWIN PARSER: the result texts of the daemon's `flag_issue` tool
 * (`apps/daemon/src/v1/mcp/tools/flag-issue/`): a recorded flag leads with its
 * handle, a refusal is an error result, and `Not recorded:` is the one refusal
 * without a code.
 */
const RECORDED = /^Flag (F-[0-9a-f]{6}) recorded\./;
const NOT_RECORDED_PREFIX = /^Not recorded: /;

function minutesOf(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 600
    ? value
    : null;
}

/**
 * TWIN PARSER: the source the daemon records for a flag
 * (`readFlagIssue`, `flag-issue.reader.ts`): a flag about instructions, or one that
 * names a source, keeps one; a named source counts only with a reference, else it
 * is `unknown`. Every word of it is the raising agent's claim.
 */
function sourceClaimOf(
  args: Record<string, unknown>,
  category: FlagCategory | null,
): { source: FlagInstructionSource | null; sourceRef: string | null } {
  const named =
    FLAG_SOURCES.find((source) => source === args.instructionSource) ?? null;
  const ref = textArg(args, 'sourceRef');
  const aboutInstructions =
    category !== null && INSTRUCTION_CATEGORIES.includes(category);
  if (!aboutInstructions && named === null) {
    return { source: null, sourceRef: null };
  }
  return {
    source:
      named !== null && named !== 'unknown' && ref !== null ? named : 'unknown',
    sourceRef: ref,
  };
}

const CODE_PREFIX = /^[A-Z][A-Z_]+: /;

/**
 * The problems of a validation refusal, which the daemon words as the JSON
 * list zod made of them under its `INVALID_ARGS: ` prefix: each as the
 * argument it names and what is wrong with it.
 */
function validationReasonOf(text: string): string | null {
  let issues: unknown;
  try {
    issues = JSON.parse(text.replace(CODE_PREFIX, ''));
  } catch {
    return null;
  }
  if (!Array.isArray(issues)) {
    return null;
  }
  const problems = issues.flatMap((issue): string[] => {
    const record = recordOf(issue);
    if (typeof record?.message !== 'string') {
      return [];
    }
    const path = Array.isArray(record.path)
      ? record.path
          .filter(
            (step) => typeof step === 'string' || typeof step === 'number',
          )
          .join('.')
      : '';
    return [path === '' ? record.message : `${path}: ${record.message}`];
  });
  return problems.length > 0 ? problems.join('; ') : null;
}

/**
 * The reason a refused call gives. `refusalReason` reads a refusal's first
 * line, which for a validation refusal is only the opening bracket of its
 * list, so that one is read whole instead.
 */
function refusalOf(text: string): string {
  const reason = refusalReason(text);
  const whole = /^[[{]$/.test(reason)
    ? (validationReasonOf(text) ??
      text.replace(CODE_PREFIX, '').replace(/\s+/g, ' ').trim())
    : reason;
  return whole.replace(NOT_RECORDED_PREFIX, '');
}

/**
 * The flag row a tool pair draws, or null when the pair is not the flag tool of
 * this run's own server. Unlike the other geniro rows it draws a refused call too:
 * a call the daemon refused is exactly the one the user has to see.
 */
export function flagToolEntryOf(pair: ToolPair): FlagToolEntry | null {
  const name = payloadString(pair.call.payload, 'name') ?? '';
  if (!isGeniroFlagToolCall(name, pair.call.runId)) {
    return null;
  }
  const args: Record<string, unknown> = toolCallArgsOf(pair.call.payload) ?? {};
  const resultPayload = recordOf(pair.result?.payload);
  const text = resultTextOf(resultPayload?.result);
  const failed = resultPayload?.isError === true;
  const category =
    FLAG_CATEGORIES.find((candidate) => candidate === args.category) ?? null;
  return {
    cost: FLAG_COSTS.find((cost) => cost === args.cost) ?? null,
    category,
    ...sourceClaimOf(args, category),
    summary: textArg(args, 'summary'),
    detail: textArg(args, 'detail'),
    minutesLost: minutesOf(args.minutesLost),
    handle: failed ? null : (RECORDED.exec(text ?? '')?.[1] ?? null),
    refusal: failed && text !== null ? refusalOf(text) : null,
  };
}

const LINE_CLASS = 'block min-w-0 py-0.5 text-xs text-muted-foreground';

interface LinePart {
  key: string;
  dot: boolean;
  className?: string;
  node: React.ReactNode;
}

/**
 * The line's parts, a dot before every one that has it. The dot sits in the
 * padding at the part's left edge and the row is shifted one padding past the
 * box that clips it, so the part that stands first on a wrapped line never
 * shows its dot, and no dot is left at the end of a line.
 */
function DottedLine({
  parts,
}: {
  parts: readonly LinePart[];
}): React.JSX.Element {
  return (
    <span className="block max-w-full min-w-0 overflow-hidden">
      <span className="-ml-[14px] flex min-w-0 flex-wrap items-center gap-y-0.5">
        {parts.map((part) => (
          <span
            key={part.key}
            className={cn(
              'relative flex max-w-full min-w-0 items-center pl-[14px]',
              part.className,
            )}>
            {' '}
            {part.dot ? (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 flex w-[14px] items-center justify-center text-muted-foreground/60">
                ·
              </span>
            ) : null}{' '}
            {part.node}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * One flag as a single compact line inside the transcript's tool run: what it
 * cost, its category or, for a flag about instructions, the source the agent
 * claimed with its reference, its summary and the handle it was recorded
 * under. A flag with a detail unfolds it on a press; the press is the only way
 * it opens.
 */
export function FlagToolRow({
  entry,
  status,
}: {
  entry: FlagToolEntry;
  status: BlockStatus;
}): React.JSX.Element {
  const running = status === 'running';
  const refused = status === 'error';
  const [open, setOpen] = useState(false);
  const replacedBySource =
    entry.source !== null &&
    entry.category !== null &&
    INSTRUCTION_CATEGORIES.includes(entry.category);
  const label = running
    ? 'Flagging a problem'
    : refused
      ? 'Flag not recorded'
      : 'Flagged a problem';
  const parts: LinePart[] = [
    {
      key: 'label',
      dot: false,
      className: 'gap-1.5',
      node: (
        <>
          <Flag aria-hidden="true" className="size-3.5 shrink-0" />
          <span
            className={cn(
              'font-medium',
              refused ? 'text-destructive' : undefined,
            )}>
            {label}
          </span>
        </>
      ),
    },
  ];
  if (entry.cost !== null) {
    parts.push({
      key: 'cost',
      dot: true,
      node: <span>{COST_WORDS[entry.cost]}</span>,
    });
  }
  if (entry.cost === 'work' && entry.minutesLost !== null) {
    parts.push({
      key: 'minutes',
      dot: true,
      node: <span>{`~${entry.minutesLost} min`}</span>,
    });
  }
  if (entry.category !== null && !replacedBySource) {
    parts.push({
      key: 'category',
      dot: true,
      node: <span>{CATEGORY_WORDS[entry.category]}</span>,
    });
  }
  if (entry.source !== null) {
    parts.push({
      key: 'source',
      dot: true,
      node: (
        <span
          data-role="flag-source"
          title={entry.source === 'unknown' ? UNKNOWN_SOURCE_TIP : SOURCE_TIP}>
          {SOURCE_WORDS[entry.source]}
        </span>
      ),
    });
  }
  if (entry.sourceRef !== null) {
    parts.push({
      key: 'source-ref',
      dot: true,
      node: (
        <span
          data-role="flag-source-ref"
          className="flex min-w-0 items-baseline gap-1"
          title={`${entry.sourceRef} — ${SOURCE_TIP}`}>
          <span className="min-w-0 truncate font-mono">{entry.sourceRef}</span>{' '}
          <span className="shrink-0 text-hint">unverified</span>
        </span>
      ),
    });
  }
  if (entry.summary !== null) {
    parts.push({
      key: 'summary',
      dot: true,
      node: (
        <span
          className="min-w-0 truncate text-foreground"
          title={entry.summary}>
          {entry.summary}
        </span>
      ),
    });
  }
  if (entry.handle !== null) {
    parts.push({
      key: 'handle',
      dot: false,
      node: <span className="font-mono text-primary">{entry.handle}</span>,
    });
  }
  if (refused && entry.refusal !== null) {
    parts.push({
      key: 'refusal',
      dot: true,
      node: <span className="text-destructive">{entry.refusal}</span>,
    });
  }
  if (running) {
    parts.push({ key: 'spinner', dot: false, node: <Spinner /> });
  }
  if (status === 'stopped') {
    parts.push({
      key: 'stopped',
      dot: true,
      node: <span className="text-muted-foreground/70">no result</span>,
    });
  }
  const line = <DottedLine parts={parts} />;
  if (entry.detail === null) {
    return (
      <div data-role="flag-tool" className={LINE_CLASS}>
        {line}
      </div>
    );
  }
  return (
    <div data-role="flag-tool" className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          LINE_CLASS,
          '-mx-1 w-full rounded-md px-1 text-left hover:bg-accent/50 hover:text-foreground',
        )}>
        {line}
      </button>
      {open ? (
        <div className="max-h-[min(24rem,60vh)] overflow-y-auto rounded-md border border-border/60 bg-muted/40 px-2 py-1.5 text-xs whitespace-pre-wrap break-words text-foreground">
          {entry.detail}
        </div>
      ) : null}
    </div>
  );
}
