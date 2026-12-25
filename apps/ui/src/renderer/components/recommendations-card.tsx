import { cva } from 'class-variance-authority';
import { Check, Sparkles } from 'lucide-react';
import { useState } from 'react';

import type { ProjectRef } from '../projects/use-projects';
import { formatMoment } from '../stats/stats-format';
import { ErrorBanner } from './error-banner';
import { MemberMarks, type MemberVerdict } from './member-marks';
import {
  CombinedTextChange,
  ContradictionOptions,
  FindingTag,
  type InstructionFinding,
  InstructionReview,
  type InstructionReviewView,
  type MeasureTextChange,
  PICK_FIRST,
  type RecommendationOptionView,
  type RecommendationSourceView,
  type RecommendationTextChangeView,
  type RecommendationTextEditView,
  SizeCaption,
  SourceList,
  TextEdits,
} from './recommendation-text-change';
import {
  Disclosure,
  NotFoldedNote,
  type ProjectionUnit,
  type RecommendationsFolds,
  type RecommendationsLook,
  RecommendationsProjection,
  SectionTitle,
  type TeamAgentStatsView,
  TeamFigures,
  type TeamStatsView,
  workedShare,
} from './recommendations-figures';
import { SplitButton } from './split-button';
import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
  TranscriptCardHeader,
} from './transcript-card';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import type { MenuGroup } from './ui/menu';
import { OptionIndicator } from './ui/option-list';
import { Select } from './ui/select';
import { Tag, type TagTone } from './ui/tag';
import { cn } from './ui/utils';

export type {
  RecommendationsFolds,
  RecommendationsLook,
  TeamStatsView,
} from './recommendations-figures';

export type RecommendationRisk = 'low' | 'medium' | 'high';
export type RecommendationTerritory = 'process' | 'domain';
export type RecommendationOutcomeStatus = 'applied' | 'skipped' | 'failed';

export const RECOMMENDATION_TARGETS = [
  'team',
  'repo',
  'user',
  'memory',
  'project',
  'overlay',
  'knowledge',
  'external',
  'geniro',
] as const;
export type RecommendationTarget = (typeof RECOMMENDATION_TARGETS)[number];

/** What the card's split button does with the ticked items. */
export const RECOMMENDATION_ACTIONS = ['cards', 'implement', 'report'] as const;
export type RecommendationAction = (typeof RECOMMENDATION_ACTIONS)[number];
type ChosenAction = Exclude<RecommendationAction, 'report'>;

/** One recommendation as the card draws it. */
export interface RecommendationView {
  id: string;
  target: RecommendationTarget;
  territory: RecommendationTerritory;
  kind: string;
  location: string;
  title: string;
  change: string;
  finding?: InstructionFinding;
  sources?: RecommendationSourceView[];
  changes?: RecommendationTextEditView[];
  textChange?: RecommendationTextChangeView;
  /** A contradiction: the ways out, one of which the user picks. */
  options?: RecommendationOptionView[];
  evidence: {
    /** The run the quote is from — a team analysis reads several. */
    runId?: string | null;
    seq: number;
    ts: string | null;
    nodeId: string | null;
    quote: string;
  }[];
  rootCause: string;
  minutesSaved: number;
  costSavedUsd: number | null;
  outcome: string | null;
  basis: string;
  confidence: number;
  risk: RecommendationRisk;
  riskNote: string;
  /** A knowledge item: the document it acts on. */
  document?: { place: string; handle: string | null; title: string | null };
  /** A knowledge item: the item holding the other side of a move. */
  movesWith?: string | null;
  /** A system analysis: the flag handles this item answers. */
  addressesFlags: readonly string[];
  /** A system analysis: the tool or capability the item is about, and its frozen figures. */
  tool?: RecommendationToolView | null;
}

/** What a system analysis proposes for one tool or capability. */
export const TOOL_VERDICTS = [
  'improve',
  'remove',
  'merge',
  'keep',
  'other',
] as const;
export type ToolVerdict = (typeof TOOL_VERDICTS)[number];

export const TOOL_SUBJECT_KINDS = [
  'tool',
  'capability',
  'skill',
  'command',
] as const;
export type ToolSubjectKind = (typeof TOOL_SUBJECT_KINDS)[number];

/** A tool item's subject and verdict, with the counters' figures the daemon froze when it filed the card. */
export interface RecommendationToolView {
  subjectKind: ToolSubjectKind;
  subject: string;
  source: string;
  verdict: ToolVerdict;
  figures: {
    calls: number;
    subagent: number;
    errors: number;
    refused: number;
    avgMs: number | null;
    avgChars: number | null;
    lastAt: string | null;
    knownSince: string | null;
    offered: number | null;
    asOf: string;
  } | null;
}

const VERDICT_TAG: Record<ToolVerdict, { tone: TagTone; label: string }> = {
  improve: { tone: { variant: 'type', hue: 'sky' }, label: 'Improve' },
  remove: { tone: { variant: 'type', hue: 'crimson' }, label: 'Remove' },
  merge: { tone: { variant: 'type', hue: 'violet' }, label: 'Merge' },
  keep: { tone: { variant: 'neutral' }, label: 'Keep' },
  other: { tone: { variant: 'neutral' }, label: 'Other' },
};

/** A subject's kind as the card names it: a Geniro tool, a CLI's own, another MCP server's. */
function subjectKindLabel(tool: RecommendationToolView): string {
  if (tool.subjectKind !== 'tool') {
    return tool.subjectKind === 'capability'
      ? 'Capability'
      : tool.subjectKind === 'skill'
        ? 'Skill'
        : 'Command';
  }
  return tool.source === 'geniro'
    ? 'Geniro tool'
    : tool.source === ''
      ? 'CLI tool'
      : `MCP tool (${tool.source})`;
}

function ToolData({
  tool,
  look,
}: {
  tool: RecommendationToolView;
  look: RecommendationsLook;
}): React.JSX.Element {
  const figures = tool.figures;
  const rows: [string, string | null][] =
    figures === null
      ? []
      : [
          [
            'Calls',
            `${figures.calls.toLocaleString('en-US')} (${figures.subagent.toLocaleString('en-US')} by sub-agents)`,
          ],
          ['Errors', figures.errors.toLocaleString('en-US')],
          ['Refused', figures.refused.toLocaleString('en-US')],
          [
            'Avg time',
            figures.avgMs === null ? null : look.formatMs(figures.avgMs),
          ],
          [
            'Avg result size',
            figures.avgChars === null
              ? null
              : `${Math.round(figures.avgChars).toLocaleString('en-US')} chars`,
          ],
          [
            'Last call',
            figures.lastAt === null ? null : formatMoment(figures.lastAt),
          ],
          [
            'Known since',
            figures.knownSince === null
              ? null
              : formatMoment(figures.knownSince),
          ],
          [
            'Offered in sessions',
            figures.offered === null
              ? null
              : figures.offered.toLocaleString('en-US'),
          ],
        ];
  return (
    <div
      data-slot="recommendation-tool-data"
      className="flex flex-col gap-1.5 text-xs">
      <p className="m-0 font-medium">
        {tool.subject}{' '}
        <span className="font-normal text-muted-foreground">
          · {subjectKindLabel(tool)}
        </span>
      </p>
      {figures === null ? (
        <p className="m-0 text-muted-foreground">
          No figures were frozen for this item.
        </p>
      ) : (
        <>
          <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 tabular-nums">
            {rows.flatMap(([label, value]) =>
              value === null
                ? []
                : [
                    <dt key={`${label}:t`} className="text-muted-foreground">
                      {label}
                    </dt>,
                    <dd key={`${label}:d`} className="m-0">
                      {value}
                    </dd>,
                  ],
            )}
          </dl>
          <p className="m-0 text-muted-foreground">
            From the counters as of {formatMoment(figures.asOf)}
          </p>
        </>
      )}
    </div>
  );
}

/** The other side of a move `id` is one side of, or null: the two are ticked together. */
export function movePartnerOf(
  items: readonly RecommendationView[],
  id: string,
): string | null {
  const own = items.find((item) => item.id === id)?.movesWith;
  return own ?? items.find((item) => item.movesWith === id)?.id ?? null;
}

export interface RecommendationHotspotView {
  title: string;
  node: string | null;
  why: string;
  items: string[];
}

/** The summary strip — every figure measured by the daemon. */
export interface RecommendationsTimingView {
  wallMs: number;
  activeMs: number;
  waitingMs: number;
  criticalPathMs: number;
  sinks: { label: string; ms: number }[];
}

/** One member as the analysis judged it — its marks, verdict and the items that carry the verdict out. */
export interface MemberAssessmentView {
  member: string;
  /** Null when the analysis found too little to judge. */
  usefulness: number | null;
  quality: number | null;
  verdict: MemberVerdict;
  summary: string;
  evidence: RecommendationView['evidence'];
  items: string[];
}

export interface RecommendationOutcomeView {
  status: RecommendationOutcomeStatus;
  note: string | null;
  backup: string | null;
}

/** A clause closed once: it may or may not end its own sentence. */
export function sentence(text: string): string {
  const trimmed = text.trimEnd();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

const RISK_BADGE: Record<RecommendationRisk, { tone: TagTone; label: string }> =
  {
    low: { tone: { variant: 'neutral' }, label: 'low risk' },
    medium: { tone: { variant: 'neutral' }, label: 'medium risk' },
    high: { tone: { variant: 'type', hue: 'crimson' }, label: 'high risk' },
  };

const TERRITORY_BADGE: Record<
  RecommendationTerritory,
  { label: string; hint: string }
> = {
  process: {
    label: 'process',
    hint: 'How the agents work: commands, retries, reading order, hand-offs, running the checks they have, parallelism, model and effort',
  },
  domain: {
    label: 'domain',
    hint: 'What the work itself needs to know: the project’s facts, procedures and constraints',
  },
};

const OUTCOME_BADGE: Record<
  RecommendationOutcomeStatus,
  { tone: TagTone; label: string }
> = {
  applied: { tone: { variant: 'type', hue: 'green' }, label: 'Applied' },
  skipped: { tone: { variant: 'neutral' }, label: 'Skipped' },
  failed: { tone: { variant: 'type', hue: 'crimson' }, label: 'Failed' },
};

const SYSTEM_ACTION_LABEL: Record<RecommendationAction, string> = {
  cards: 'Create cards',
  implement: 'Implement right away',
  report: 'Keep as report',
};

const SYSTEM_ACTION_GROUPS: MenuGroup[] = [
  {
    items: RECOMMENDATION_ACTIONS.map((value) => ({
      value,
      label: SYSTEM_ACTION_LABEL[value],
    })),
  },
];

const TICKET_KEY = /^[A-Z][A-Z0-9]*-\d+$/;
const TASK_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILED_NOTE = /^(?<phrase>filed to start|filed|started) (?<key>\S+)$/;
const START_FAILED_NOTE = /^could not start (?<key>\S+): (?<reason>[\s\S]+)$/;

export interface SystemOutcome {
  /** The ticket key the card was filed as, or the task id when it has none. */
  key: string;
  state: 'filed' | 'start requested' | 'started' | 'start failed';
  /** Why the filed card's start failed; null in every other state. */
  reason: string | null;
}

function isCardKey(key: string): boolean {
  return TICKET_KEY.test(key) || TASK_ID.test(key);
}

/** The board card a system item's outcome says it became, or null for any other outcome. */
export function systemOutcomeOf(
  outcome: Pick<RecommendationOutcomeView, 'status' | 'note'>,
): SystemOutcome | null {
  if (outcome.note === null) {
    return null;
  }
  if (outcome.status === 'failed') {
    const match = START_FAILED_NOTE.exec(outcome.note);
    const key = match?.groups?.key;
    const reason = match?.groups?.reason;
    return key === undefined || reason === undefined || !isCardKey(key)
      ? null
      : { key, state: 'start failed', reason };
  }
  if (outcome.status !== 'applied') {
    return null;
  }
  const match = FILED_NOTE.exec(outcome.note);
  const phrase = match?.groups?.phrase;
  const key = match?.groups?.key;
  if (key === undefined || phrase === undefined || !isCardKey(key)) {
    return null;
  }
  const state =
    phrase === 'filed to start'
      ? 'start requested'
      : phrase === 'started'
        ? 'started'
        : 'filed';
  return { key, state, reason: null };
}

function isRecommendationAction(value: string): value is RecommendationAction {
  return (RECOMMENDATION_ACTIONS as readonly string[]).includes(value);
}

/**
 * Where the card's ticked items are kept until Apply — per thread, by the
 * caller, so a row redrawn before Apply keeps them; absent keeps them for
 * the card's own life.
 */
export interface RecommendationsSelection {
  picked: readonly string[];
  setPicked: (ids: readonly string[]) => void;
  /** The option picked for each contradiction, by item id. */
  choices: Readonly<Record<string, string>>;
  setChoice: (itemId: string, optionId: string) => void;
}

/** The option of a contradiction `choices` picks, or undefined while it has none. */
function chosenOptionOf(
  item: RecommendationView,
  choices: Readonly<Record<string, string>>,
): RecommendationOptionView | undefined {
  return item.options?.find((option) => option.id === choices[item.id]);
}

function minutesDelta(
  minutes: number,
  look: RecommendationsLook,
  unit: ProjectionUnit,
): string {
  const ms = Math.abs(minutes) * 60_000;
  return `${minutes > 0 ? '−' : '+'}${look.formatMs(ms)}/${unit}`;
}

function usdDelta(
  usd: number,
  look: RecommendationsLook,
  unit: ProjectionUnit,
): string {
  return `${usd > 0 ? '−' : '+'}${look.formatUsd(Math.abs(usd))}/${unit}`;
}

const fixToggle = cva(
  'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default',
  {
    variants: {
      on: {
        true: 'border-primary/40 bg-primary/10 text-primary',
        false:
          'border-border text-muted-foreground enabled:hover:text-foreground',
      },
    },
  },
);

function TimingStrip({
  timing,
  look,
}: {
  timing: RecommendationsTimingView;
  look: RecommendationsLook;
}): React.JSX.Element {
  const total = Math.max(1, timing.wallMs);
  const sinks = timing.sinks.filter((sink) => sink.ms > 0);
  return (
    <div data-slot="recommendations-timing" className="flex flex-col gap-1.5">
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {(
          [
            ['Wall', timing.wallMs],
            ['Active', timing.activeMs],
            ['Waiting on you', timing.waitingMs],
            ['Critical path', timing.criticalPathMs],
          ] as const
        ).map(([label, ms]) => (
          <div key={label} className="flex items-baseline gap-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="m-0 font-medium tabular-nums">
              {look.formatMs(ms)}
            </dd>
          </div>
        ))}
      </dl>
      {sinks.length === 0 ? null : (
        <>
          <div
            role="img"
            aria-label={`Where the critical path went: ${sinks
              .map((sink) => `${sink.label} ${look.formatMs(sink.ms)}`)
              .join(', ')}`}
            className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
            {sinks.map((sink, index) => (
              <span
                key={sink.label}
                className="h-full"
                style={{
                  width: `${Math.min(100, (sink.ms / total) * 100)}%`,
                  background: look.sinkColor(index),
                }}
              />
            ))}
          </div>
          <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[11px] text-muted-foreground">
            {sinks.map((sink, index) => (
              <li key={sink.label} className="flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ background: look.sinkColor(index) }}
                />
                {sink.label} · {look.formatMs(sink.ms)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function EvidenceList({
  evidence,
}: {
  evidence: RecommendationView['evidence'];
}): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {evidence.map((entry, index) => (
        <li key={`${entry.seq}:${index}`} className="min-w-0">
          <span className="font-mono text-[11px] text-muted-foreground">
            {[
              entry.runId === null || entry.runId === undefined
                ? null
                : `run ${entry.runId.slice(0, 8)}`,
              `seq ${entry.seq}`,
              entry.nodeId,
              entry.ts,
            ]
              .filter((part): part is string => part !== null)
              .join(' · ')}
          </span>
          <blockquote className="m-0 border-l-2 border-border pl-2 break-words text-muted-foreground">
            {entry.quote}
          </blockquote>
        </li>
      ))}
    </ul>
  );
}

/** The card's items named by `ids`, each a toggle that ticks it on the card. */
function ItemToggles({
  label,
  ids,
  items,
  selected,
  locked,
  blocked,
  slot,
  onToggle,
}: {
  label: string;
  ids: readonly string[];
  items: readonly RecommendationView[];
  selected: readonly string[];
  locked: boolean;
  blocked: ReadonlySet<string>;
  slot: string;
  onToggle: (id: string) => void;
}): React.JSX.Element | null {
  const named = ids.flatMap((id) => {
    const item = items.find((each) => each.id === id);
    return item === undefined ? [] : [item];
  });
  if (named.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      {named.map((item) => {
        const on = selected.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            data-slot={slot}
            aria-pressed={on}
            disabled={locked || blocked.has(item.id)}
            title={blocked.has(item.id) ? PICK_FIRST : item.title}
            onClick={() => onToggle(item.id)}
            className={cn(
              fixToggle({ on }),
              !locked && blocked.has(item.id) && 'opacity-40',
            )}>
            {on ? <Check aria-hidden="true" className="size-3" /> : null}
            {item.id}
          </button>
        );
      })}
    </div>
  );
}

const FILED_STATE_BADGE: Record<
  Exclude<SystemOutcome['state'], 'filed'>,
  { tone: TagTone; label: string }
> = {
  'start requested': { tone: { variant: 'neutral' }, label: 'Start requested' },
  started: { tone: { variant: 'type', hue: 'green' }, label: 'Started' },
  'start failed': OUTCOME_BADGE.failed,
};

function FiledBadges({ filed }: { filed: SystemOutcome }): React.JSX.Element {
  const state = filed.state === 'filed' ? null : FILED_STATE_BADGE[filed.state];
  return (
    <>
      <Tag data-slot="recommendation-filed">{filed.key}</Tag>
      {state === null ? null : (
        <Tag {...state.tone} data-slot="recommendation-outcome">
          {state.label}
        </Tag>
      )}
    </>
  );
}

/** An item that rests on the team's text alone, so it claims no time and no money. */
function isTextOnly(item: RecommendationView): boolean {
  return (
    item.evidence.length === 0 && item.minutesSaved === 0 && !item.costSavedUsd
  );
}

function ItemRow({
  item,
  moveWith,
  selected,
  locked,
  blocked,
  chosen,
  onPick,
  outcome,
  queued,
  folds,
  look,
  unit,
  onToggle,
}: {
  item: RecommendationView;
  /** The other side of the move this item is one side of. */
  moveWith: string | null;
  selected: boolean;
  locked: boolean;
  /** It, or its move partner, is a contradiction with no option picked. */
  blocked: boolean;
  /** The option picked on a contradiction. */
  chosen: RecommendationOptionView | undefined;
  onPick: (optionId: string) => void;
  outcome: RecommendationOutcomeView | null;
  queued: boolean;
  folds: RecommendationsFolds;
  look: RecommendationsLook;
  unit: ProjectionUnit;
  onToggle: () => void;
}): React.JSX.Element {
  const risk = RISK_BADGE[item.risk];
  const territory = TERRITORY_BADGE[item.territory];
  const filed = outcome === null ? null : systemOutcomeOf(outcome);
  const result =
    outcome === null || filed !== null ? null : OUTCOME_BADGE[outcome.status];
  const note =
    outcome === null
      ? null
      : filed === null
        ? outcome.note
        : filed.reason === null
          ? null
          : `Could not start: ${filed.reason}`;
  const facts = [
    `${territory.label}: ${territory.hint}`,
    item.kind,
    moveWith === null ? null : `moves with ${moveWith}`,
    item.minutesSaved === 0
      ? null
      : minutesDelta(item.minutesSaved, look, unit),
    item.costSavedUsd === null || item.costSavedUsd === 0
      ? null
      : usdDelta(item.costSavedUsd, look, unit),
    `confidence ${item.confidence}/5`,
    risk.label,
    item.outcome,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const size =
    item.options === undefined ? item.textChange : chosen?.textChange;
  const sources = item.sources ?? [];
  const textOnly = isTextOnly(item);
  return (
    <li
      data-slot="recommendation-row"
      data-id={item.id}
      className="flex min-w-0 flex-col gap-1 rounded-md px-1 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`${item.id} ${item.title}${blocked && !locked ? ` — ${PICK_FIRST.toLowerCase()}` : ''}`}
          title={blocked && !locked ? PICK_FIRST : facts}
          disabled={locked || blocked}
          onClick={onToggle}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default',
            blocked && !locked && '[&_[data-slot=option-indicator]]:opacity-40',
          )}>
          <OptionIndicator arity="many" chosen={selected} />
          <span className="min-w-0 text-sm break-words">
            {item.title}
            {item.finding === undefined ? null : (
              <>
                {' '}
                <FindingTag
                  finding={item.finding}
                  className="relative bottom-[1.5px] align-middle"
                />
              </>
            )}
          </span>
        </button>
        {item.tool === null || item.tool === undefined ? null : (
          <Tag
            {...VERDICT_TAG[item.tool.verdict].tone}
            title={`${VERDICT_TAG[item.tool.verdict].label} ${item.tool.subject}`}
            data-slot="recommendation-verdict">
            {VERDICT_TAG[item.tool.verdict].label}
          </Tag>
        )}
        {filed !== null ? (
          <FiledBadges filed={filed} />
        ) : result ? (
          <Tag {...result.tone} data-slot="recommendation-outcome">
            {result.label}
          </Tag>
        ) : queued ? (
          <Tag data-slot="recommendation-outcome">Queued</Tag>
        ) : null}
      </div>
      {size === undefined ? null : (
        <div className="pl-6">
          <SizeCaption textChange={size} />
        </div>
      )}
      {outcome !== null && (note !== null || outcome.backup !== null) ? (
        <p className="m-0 pl-6 text-xs text-muted-foreground">
          {[note, outcome.backup === null ? null : `backup: ${outcome.backup}`]
            .filter((part): part is string => part !== null)
            .join(' · ')}
        </p>
      ) : null}
      {item.options === undefined ? null : (
        <div className="flex min-w-0 flex-col gap-2 pl-5">
          {sources.length === 0 ? null : <SourceList sources={sources} />}
          <ContradictionOptions
            itemId={item.id}
            options={item.options}
            chosen={chosen?.id ?? null}
            locked={locked}
            folds={folds}
            onPick={onPick}
          />
        </div>
      )}
      <div className="flex flex-col gap-0.5 pl-5">
        <Disclosure
          label="Why"
          open={folds.isOpen(`${item.id}:why`)}
          onToggle={() => folds.toggle(`${item.id}:why`)}>
          <div className="flex flex-col gap-1.5 text-xs leading-relaxed">
            <p className="m-0">{item.rootCause}</p>
            {item.options !== undefined || sources.length === 0 ? null : (
              <SourceList sources={sources} />
            )}
            {item.evidence.length === 0 ? null : (
              <EvidenceList evidence={item.evidence} />
            )}
            <p className="m-0 text-muted-foreground">
              {textOnly
                ? 'Seen in the team’s text; no run shows it cost time or money.'
                : `Estimate: ${sentence(item.basis)}`}{' '}
              If wrong: {item.riskNote}
            </p>
            {item.addressesFlags.length === 0 ? null : (
              <p
                data-slot="recommendation-flags"
                className="m-0 text-muted-foreground">
                Answers flags {item.addressesFlags.join(', ')}
              </p>
            )}
          </div>
        </Disclosure>
        {item.tool === null || item.tool === undefined ? null : (
          <Disclosure
            label="Data"
            open={folds.isOpen(`${item.id}:data`)}
            onToggle={() => folds.toggle(`${item.id}:data`)}>
            <ToolData tool={item.tool} look={look} />
          </Disclosure>
        )}
        {item.options !== undefined ? null : (
          <Disclosure
            label="Change"
            open={folds.isOpen(`${item.id}:change`)}
            onToggle={() => folds.toggle(`${item.id}:change`)}>
            {item.changes === undefined ? (
              <>
                <p className="m-0 mb-1 font-mono text-[11px] text-muted-foreground">
                  {item.document === undefined
                    ? item.location
                    : `${item.document.place} · ${item.document.handle ?? item.document.title ?? item.location}`}
                </p>
                <pre className="m-0 max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">
                  {item.change}
                </pre>
              </>
            ) : (
              <TextEdits changes={item.changes} textChange={item.textChange} />
            )}
          </Disclosure>
        )}
      </div>
    </li>
  );
}

function HotspotFigures({
  agent,
  stats,
  look,
  named = true,
}: {
  agent: TeamAgentStatsView;
  stats: TeamStatsView;
  look: RecommendationsLook;
  /** Lead with the agent's name; off where the row already names it. */
  named?: boolean;
}): React.JSX.Element {
  const share = workedShare(stats, agent);
  return (
    <p
      data-slot="analysis-hotspot-figures"
      className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
      {named ? (
        <span className="font-medium text-foreground">{agent.node}</span>
      ) : null}
      {agent.workedPerRunMs === null ? null : (
        <span>{look.formatMs(agent.workedPerRunMs)}/run</span>
      )}
      {share === null ? null : (
        <span>{look.formatPercent(share * 100)} of the agents’ time</span>
      )}
      {agent.costPerRunUsd === null ? null : (
        <span>{look.formatUsd(agent.costPerRunUsd)}/run</span>
      )}
      {agent.failedTurns === 0 ? null : (
        <span className="text-destructive">
          {agent.failedTurns} failed turn{agent.failedTurns === 1 ? '' : 's'}
        </span>
      )}
    </p>
  );
}

function Hotspots({
  hotspots,
  stats,
  items,
  selected,
  locked,
  blocked,
  look,
  onToggle,
}: {
  hotspots: readonly RecommendationHotspotView[];
  stats: TeamStatsView | null;
  items: readonly RecommendationView[];
  selected: readonly string[];
  locked: boolean;
  blocked: ReadonlySet<string>;
  look: RecommendationsLook;
  onToggle: (id: string) => void;
}): React.JSX.Element {
  return (
    <section
      data-slot="analysis-hotspots"
      className="flex min-w-0 flex-col gap-2">
      <SectionTitle>What costs the most, and why</SectionTitle>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {hotspots.map((hotspot, index) => {
          const agent =
            hotspot.node === null
              ? null
              : (stats?.agents.find((each) => each.node === hotspot.node) ??
                null);
          return (
            <li
              key={`${index}:${hotspot.title}`}
              data-slot="analysis-hotspot"
              className="flex min-w-0 gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary tabular-nums">
                {index + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="m-0 text-sm font-medium break-words">
                  {hotspot.title}
                </p>
                {agent === null || stats === null ? null : (
                  <HotspotFigures agent={agent} stats={stats} look={look} />
                )}
                <p className="m-0 text-xs leading-relaxed break-words text-muted-foreground">
                  {hotspot.why}
                </p>
                <ItemToggles
                  label="Fixed by"
                  ids={hotspot.items}
                  items={items}
                  selected={selected}
                  locked={locked}
                  blocked={blocked}
                  slot="analysis-hotspot-fix"
                  onToggle={onToggle}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function MemberAssessments({
  members,
  stats,
  items,
  selected,
  locked,
  blocked,
  look,
  folds,
  onToggle,
}: {
  members: readonly MemberAssessmentView[];
  stats: TeamStatsView | null;
  items: readonly RecommendationView[];
  selected: readonly string[];
  locked: boolean;
  blocked: ReadonlySet<string>;
  look: RecommendationsLook;
  folds: RecommendationsFolds;
  onToggle: (id: string) => void;
}): React.JSX.Element {
  const assessed = new Set(members.map((member) => member.member));
  const unassessed = (stats?.agents ?? [])
    .map((agent) => agent.node)
    .filter((node) => !assessed.has(node));
  return (
    <section
      data-slot="analysis-members"
      className="flex min-w-0 flex-col gap-2">
      <SectionTitle>How each member did</SectionTitle>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {members.map((member) => {
          const agent =
            stats?.agents.find((each) => each.node === member.member) ?? null;
          const fold = `member:${member.member}`;
          return (
            <li
              key={member.member}
              data-slot="analysis-member"
              data-member={member.member}
              className="flex min-w-0 flex-col gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-sm font-medium break-words">
                  {member.member}
                </span>
                <MemberMarks
                  usefulness={member.usefulness}
                  quality={member.quality}
                  verdict={member.verdict}
                />
              </div>
              {agent === null || stats === null ? null : (
                <HotspotFigures
                  agent={agent}
                  stats={stats}
                  look={look}
                  named={false}
                />
              )}
              <p className="m-0 text-xs leading-relaxed break-words text-muted-foreground">
                {member.summary}
              </p>
              <ItemToggles
                label="Carried out by"
                ids={member.items}
                items={items}
                selected={selected}
                locked={locked}
                blocked={blocked}
                slot="analysis-member-fix"
                onToggle={onToggle}
              />
              <Disclosure
                label="Evidence"
                open={folds.isOpen(fold)}
                onToggle={() => folds.toggle(fold)}>
                <div className="text-xs leading-relaxed">
                  <EvidenceList evidence={member.evidence} />
                </div>
              </Disclosure>
            </li>
          );
        })}
      </ul>
      {unassessed.length === 0 ? null : (
        <p
          data-slot="analysis-members-unassessed"
          className="m-0 text-[11px] text-muted-foreground">
          Not assessed: {unassessed.join(', ')}
        </p>
      )}
    </section>
  );
}

function ChooseProjectDialog({
  action,
  projects,
  onConfirm,
  onClose,
}: {
  action: ChosenAction;
  projects: readonly ProjectRef[];
  onConfirm: (projectId: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [projectId, setProjectId] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={
        action === 'cards'
          ? 'Create cards in which project?'
          : 'Implement right away in which project?'
      }>
      <div className="flex min-w-0 flex-col gap-3">
        {projects.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">
            There is no project to file cards in.
          </p>
        ) : (
          <Select
            aria-label="Project"
            variant="ghost"
            groups={[
              {
                items: projects.map((project) => ({
                  value: project.id,
                  label: project.name,
                  title: project.folder,
                })),
              },
            ]}
            value={projectId}
            placeholder="Choose a project"
            onValueChange={setProjectId}
          />
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={projectId === null}
            onClick={() => {
              if (projectId !== null) {
                onConfirm(projectId);
              }
            }}>
            {SYSTEM_ACTION_LABEL[action]}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function projectionScope(
  kept: readonly string[] | null,
  picked: readonly string[],
  total: number,
): string {
  if (kept !== null) {
    return kept.length === 0
      ? 'nothing applied'
      : `with the ${kept.length} applied`;
  }
  if (picked.length > 0) {
    return `with the ${picked.length} selected`;
  }
  return total === 1 ? 'with the recommendation' : `with all ${total}`;
}

/**
 * An analysis's card: what the analysed runs took, where the time and money
 * went and why, the changes it suggests — each one ticked or left and then
 * applied together — and what the runs would take with them.
 *
 * Three states, read from the props rather than held here: selecting (no Apply
 * sent yet), applying (an Apply was sent and some of its items have no outcome
 * yet), applied (every selected item has one). Only the first takes a press —
 * an Apply is sent once.
 */
export function RecommendationsCard({
  summary,
  timing,
  teamStats = null,
  notFolded = 0,
  hotspots = [],
  members = [],
  team,
  items,
  applied,
  outcomes,
  sending = false,
  error = null,
  look,
  folds,
  selection,
  onApply,
  onKeep,
  keptAsReport = false,
  actions,
  onDismissError,
  instructionReview = null,
  measure = null,
  appliedChoices = null,
}: {
  summary: string | null;
  timing: RecommendationsTimingView | null;
  teamStats?: TeamStatsView | null;
  /** Analysed runs the daemon had no time to fold: `teamStats` is over the rest, or absent when none was. */
  notFolded?: number;
  hotspots?: readonly RecommendationHotspotView[];
  /** Each member as the analysis judged it; a plain chat has none. */
  members?: readonly MemberAssessmentView[];
  /** The analysed thread is a team; a plain chat gets no Team group. */
  team: boolean;
  items: readonly RecommendationView[];
  /** The ids the Apply sent, or null while none has been. */
  applied: readonly string[] | null;
  outcomes: Readonly<Record<string, RecommendationOutcomeView>>;
  /** The Apply is on its way to the daemon. */
  sending?: boolean;
  error?: string | null;
  look: RecommendationsLook;
  folds?: RecommendationsFolds;
  selection?: RecommendationsSelection;
  /** Absent draws the card read-only (no Apply). */
  onApply?: (ids: string[], choices: Record<string, string>) => void;
  /** Settles the card as a report, applying nothing; drawn beside Apply. */
  onKeep?: () => void;
  /** The card was settled by Keep as report rather than applied. */
  keptAsReport?: boolean;
  /**
   * A system analysis's card: its button files the ticked items as cards, or
   * starts them, in a project chosen in a dialog; it replaces `onApply`.
   */
  actions?: {
    projects: readonly ProjectRef[];
    onAction: (
      action: RecommendationAction,
      ids: string[],
      projectId: string | null,
    ) => void;
  };
  onDismissError?: () => void;
  instructionReview?: InstructionReviewView | null;
  /** Absent draws no combined figure. */
  measure?: MeasureTextChange | null;
  appliedChoices?: Readonly<Record<string, string>> | null;
}): React.JSX.Element {
  const [localPicked, setLocalPicked] = useState<readonly string[]>([]);
  const picked = selection?.picked ?? localPicked;
  const setPicked = selection?.setPicked ?? setLocalPicked;
  const [localChoices, setLocalChoices] = useState<Record<string, string>>({});
  const pickedChoices = selection?.choices ?? localChoices;
  const setChoice =
    selection?.setChoice ??
    ((itemId: string, optionId: string): void =>
      setLocalChoices((current) => ({ ...current, [itemId]: optionId })));
  const [localFolds, setLocalFolds] = useState<ReadonlySet<string>>(new Set());
  const [systemAction, setSystemAction] =
    useState<RecommendationAction>('cards');
  const [choosing, setChoosing] = useState<ChosenAction | null>(null);
  const foldsInUse: RecommendationsFolds = folds ?? {
    isOpen: (key) => localFolds.has(key),
    toggle: (key) =>
      setLocalFolds((current) => {
        const next = new Set(current);
        if (!next.delete(key)) {
          next.add(key);
        }
        return next;
      }),
  };
  const choices = applied === null ? pickedChoices : (appliedChoices ?? {});
  const pairOf = (id: string): string[] => {
    const partner = movePartnerOf(items, id);
    return partner === null ? [id] : [id, partner];
  };
  const needsPick = (
    id: string,
    picks: Readonly<Record<string, string>>,
  ): boolean => {
    const item = items.find((each) => each.id === id);
    return (
      item?.options !== undefined && chosenOptionOf(item, picks) === undefined
    );
  };
  const blocked = new Set(
    items
      .map((item) => item.id)
      .filter((id) => pairOf(id).some((each) => needsPick(each, choices))),
  );
  const selected =
    applied === null
      ? picked.filter((id) => !blocked.has(id))
      : applied.filter((id) => outcomes[id]?.status !== 'skipped');
  const canAct = actions !== undefined || onApply !== undefined;
  const locked = applied !== null || sending || !canAct;
  const pending =
    applied !== null && applied.some((id) => outcomes[id] === undefined);
  const kept =
    applied === null
      ? null
      : applied.filter((id) => {
          const status = outcomes[id]?.status;
          return status !== 'failed' && status !== 'skipped';
        });
  const projectedIds = kept ?? (selected.length === 0 ? null : selected);
  const projected =
    projectedIds === null
      ? items
      : items.filter((item) => projectedIds.includes(item.id));
  const minutesSaved = projected.reduce(
    (sum, item) => sum + item.minutesSaved,
    0,
  );
  const priced = projected.filter((item) => item.costSavedUsd !== null);
  const costSavedUsd =
    priced.length === 0
      ? null
      : priced.reduce((sum, item) => sum + (item.costSavedUsd ?? 0), 0);
  const groups = (
    [
      ['geniro', 'Geniro — code and system instructions'],
      ['team', 'Team instructions'],
      ['repo', 'Repository'],
      ['user', 'Your agent instructions'],
      ['memory', 'Memory'],
      ['project', 'Project instructions'],
      ['overlay', 'Project overlay'],
      ['knowledge', 'Knowledge'],
      ['external', 'Other repositories'],
    ] as const
  )
    .filter(([target]) => target !== 'team' || team)
    .map(([target, label]) => ({
      label,
      items: items.filter((item) => item.target === target),
    }))
    .filter((group) => group.items.length > 0);
  const unit: ProjectionUnit = team ? 'run' : 'thread';
  const projectionPopulation =
    teamStats?.population === null || teamStats?.population === undefined
      ? null
      : {
          runs: teamStats.population.runs,
          sampleRuns: teamStats.runs,
          costPerRunUsd: teamStats.population.perRun.costUsd,
        };
  const hotNodes = new Set(
    hotspots.flatMap((hotspot) =>
      hotspot.node === null ? [] : [hotspot.node],
    ),
  );

  const pressSystemAction = (action: RecommendationAction): void => {
    if (actions === undefined) {
      return;
    }
    if (action === 'report') {
      actions.onAction('report', [], null);
      return;
    }
    const filesCards = items.some(
      (item) => item.target === 'geniro' && selected.includes(item.id),
    );
    if (!filesCards) {
      actions.onAction(action, [...selected], null);
      return;
    }
    setChoosing(action);
  };

  const toggle = (id: string): void => {
    const both = pairOf(id);
    if (selected.includes(id)) {
      setPicked(picked.filter((value) => !both.includes(value)));
    } else if (!blocked.has(id)) {
      setPicked([...new Set([...picked, ...both])]);
    }
  };

  const pickOption = (id: string, optionId: string): void => {
    setChoice(id, optionId);
    const both = pairOf(id);
    const next = { ...pickedChoices, [id]: optionId };
    if (!both.some((each) => needsPick(each, next))) {
      setPicked([...new Set([...picked, ...both])]);
    }
  };

  const tickedChoices = Object.fromEntries(
    items.flatMap((item) => {
      const option = selected.includes(item.id)
        ? chosenOptionOf(item, choices)
        : undefined;
      return option === undefined ? [] : [[item.id, option.id]];
    }),
  );
  const carriesText = selected.some((id) => {
    const item = items.find((each) => each.id === id);
    return item?.changes !== undefined || item?.options !== undefined;
  });

  const hasFooter = items.length > 0 && applied === null && canAct;
  const failure =
    error === null ? null : (
      <ErrorBanner
        className="w-full"
        message={error}
        onDismiss={onDismissError ?? (() => undefined)}
      />
    );

  return (
    <TranscriptCard
      data-slot="recommendations-card"
      data-state={
        applied === null ? 'selecting' : pending ? 'applying' : 'applied'
      }
      className="min-w-0">
      <TranscriptCardHeader
        icon={<Sparkles aria-hidden="true" />}
        title={
          teamStats !== null
            ? `Team analysis · ${teamStats.runs} run${teamStats.runs === 1 ? '' : 's'}`
            : hotspots.length > 0
              ? team
                ? 'Team analysis'
                : 'Analysis of this thread'
              : actions !== undefined || team
                ? 'Recommendations'
                : 'Analysis of this thread'
        }
        meta={
          keptAsReport
            ? 'You kept it as a report'
            : actions !== undefined || teamStats !== null || team
              ? undefined
              : `${items.length} recommendation${items.length === 1 ? '' : 's'}`
        }
      />
      <TranscriptCardBody className="flex min-w-0 flex-col gap-4">
        {summary === null ? null : (
          <p className="m-0 text-[12.5px] leading-relaxed text-muted-foreground">
            {summary}
          </p>
        )}
        {timing === null ? null : <TimingStrip timing={timing} look={look} />}
        <NotFoldedNote read={teamStats?.runs ?? 0} notFolded={notFolded} />
        {teamStats === null ? null : (
          <TeamFigures
            stats={teamStats}
            look={look}
            folds={foldsInUse}
            hotNodes={hotNodes}
          />
        )}
        {hotspots.length === 0 ? null : (
          <Hotspots
            hotspots={hotspots}
            stats={teamStats}
            items={items}
            selected={selected}
            locked={locked}
            blocked={blocked}
            look={look}
            onToggle={toggle}
          />
        )}
        {members.length === 0 ? null : (
          <MemberAssessments
            members={members}
            stats={teamStats}
            items={items}
            selected={selected}
            locked={locked}
            blocked={blocked}
            look={look}
            folds={foldsInUse}
            onToggle={toggle}
          />
        )}
        {instructionReview === null ? null : (
          <InstructionReview review={instructionReview} />
        )}
        {items.length === 0 ? (
          <p className="m-0 text-xs text-muted-foreground">
            {hotspots.length === 0
              ? 'No recommendations — nothing was found worth changing.'
              : 'No recommendations on this card.'}
          </p>
        ) : (
          <div className="flex min-w-0 flex-col gap-2">
            {teamStats === null && hotspots.length === 0 ? null : (
              <SectionTitle>Recommendations</SectionTitle>
            )}
            {groups.map((group) => (
              <section
                key={group.label}
                className="flex min-w-0 flex-col gap-0.5">
                <h4 className="m-0 px-1 text-[12px] font-medium text-muted-foreground">
                  {group.label}
                </h4>
                <ul className="m-0 flex list-none flex-col p-0">
                  {group.items.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      moveWith={movePartnerOf(items, item.id)}
                      selected={selected.includes(item.id)}
                      locked={locked}
                      blocked={blocked.has(item.id)}
                      chosen={chosenOptionOf(item, choices)}
                      onPick={(optionId) => pickOption(item.id, optionId)}
                      outcome={outcomes[item.id] ?? null}
                      queued={applied?.includes(item.id) === true}
                      folds={foldsInUse}
                      look={look}
                      unit={unit}
                      onToggle={() => toggle(item.id)}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        {applied !== null || measure === null || !carriesText ? null : (
          <CombinedTextChange
            ids={selected}
            choices={tickedChoices}
            measure={measure}
          />
        )}
        {items.every(isTextOnly) ? null : (
          <RecommendationsProjection
            baseline={{
              wallMs: teamStats?.perRun.wallMs ?? timing?.wallMs ?? null,
              costUsd: teamStats?.perRun.costUsd ?? null,
            }}
            minutesSaved={minutesSaved}
            costSavedUsd={costSavedUsd}
            scope={projectionScope(kept, selected, items.length)}
            unit={unit}
            population={projectionPopulation}
            look={look}
          />
        )}
        {hasFooter ? null : failure}
        {!hasFooter ? null : (
          <TranscriptCardFooter
            data-slot="recommendations-footer"
            className="px-0 pb-0">
            {failure}
            {actions === undefined ? null : (
              <>
                <span className="mr-auto text-xs text-muted-foreground">
                  {selected.length} of {items.length} selected
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={sending}
                  onClick={() =>
                    setPicked(
                      items
                        .map((item) => item.id)
                        .filter((id) => !blocked.has(id)),
                    )
                  }>
                  Select all
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={sending || selected.length === 0}
                  onClick={() => setPicked([])}>
                  Clear
                </Button>
              </>
            )}
            {actions === undefined && onKeep !== undefined ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-[420px]:flex-1"
                disabled={sending}
                onClick={onKeep}>
                Keep as report
              </Button>
            ) : null}
            {actions === undefined ? (
              <Button
                type="button"
                size="sm"
                className="max-[420px]:flex-1"
                busy={sending}
                disabled={selected.length === 0}
                onClick={() => onApply?.([...selected], tickedChoices)}>
                {selected.length === 0
                  ? 'Apply selected'
                  : `Apply ${selected.length} selected`}
              </Button>
            ) : (
              <SplitButton
                className="max-[420px]:w-full"
                groups={SYSTEM_ACTION_GROUPS}
                value={systemAction}
                menuLabel="Report actions"
                busy={sending}
                disabled={systemAction !== 'report' && selected.length === 0}
                menuDisabled={sending}
                onClick={() => pressSystemAction(systemAction)}
                onSelect={(value) => {
                  if (isRecommendationAction(value)) {
                    setSystemAction(value);
                  }
                }}>
                {SYSTEM_ACTION_LABEL[systemAction]}
              </SplitButton>
            )}
          </TranscriptCardFooter>
        )}
        {actions === undefined || choosing === null ? null : (
          <ChooseProjectDialog
            action={choosing}
            projects={actions.projects}
            onClose={() => setChoosing(null)}
            onConfirm={(projectId) => {
              actions.onAction(choosing, [...selected], projectId);
              setChoosing(null);
            }}
          />
        )}
      </TranscriptCardBody>
    </TranscriptCard>
  );
}
