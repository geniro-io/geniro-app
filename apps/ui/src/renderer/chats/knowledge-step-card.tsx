import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  FileText,
  TriangleAlert,
} from 'lucide-react';
import { useContext, useState } from 'react';

import { SECTION_LABEL_CLASS } from '../command-center/inbox-card-parts';
import { ClampedText } from '../components/clamped-text';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { formatBytes } from '../format-bytes';
import { KnowledgeOpenContext } from './knowledge-tool-row';
import { formatAgo } from './relative-time';
import { recordOf } from './tool-result-text';
import { oneOf } from './transcript-payload';

/**
 * A `knowledge_manage` card's own part of its input, read defensively.
 *
 * TWIN PARSER: apps/daemon/src/v1/agents/chat.types.ts
 * `ResourceCardKnowledge`. A shape change there must be mirrored here.
 */
const STEPS = [
  'move',
  'rename',
  'archive',
  'restore',
  'delete',
  'index',
  'search_only',
  'restore_version',
] as const;
type KnowledgeStepKind = (typeof STEPS)[number];

interface StepDocument {
  id: string;
  title: string;
  place: string;
  bytes: number | null;
  lastReadAt: string | null;
  archived: boolean;
}

interface StepCheck {
  label: string;
  items: { text: string; warn: boolean }[];
  unseen: string | null;
}

export interface KnowledgeStep {
  step: KnowledgeStepKind;
  documents: [StepDocument, ...StepDocument[]];
  routes: { label: string; was: string; becomes: string }[];
  reason: string;
  /** Undefined for a step that takes nothing away; null when nothing stands in. */
  replacedBy: { kind: 'path' | 'document'; name: string } | null | undefined;
  lost: string | null;
  checks: StepCheck[];
  after: string;
}

/** How many documents a card names before Show all. */
const DOCUMENTS_SHOWN = 3;

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readEach<T>(
  value: unknown,
  read: (record: Record<string, unknown>) => T | null,
): T[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const record = recordOf(entry);
    const item = record === null ? null : read(record);
    return item === null ? [] : [item];
  });
}

function replacementOf(value: unknown): KnowledgeStep['replacedBy'] {
  if (value === undefined) {
    return undefined;
  }
  const record = recordOf(value);
  const path = textOf(record?.path);
  const title = textOf(record?.title);
  return path !== null
    ? { kind: 'path', name: path }
    : title !== null
      ? { kind: 'document', name: title }
      : null;
}

/** The step a card's `knowledge` describes, or null for a card written before it had one. */
export function knowledgeStepOf(value: unknown): KnowledgeStep | null {
  const record = recordOf(value);
  const step = oneOf(record?.step, STEPS);
  const reason = textOf(record?.reason);
  const after = textOf(record?.after);
  const [first, ...rest] = readEach(
    record?.documents,
    (entry): StepDocument | null => {
      const id = textOf(entry.id);
      const title = textOf(entry.title);
      return id === null || title === null
        ? null
        : {
            id,
            title,
            place: textOf(entry.place) ?? '',
            bytes: typeof entry.bytes === 'number' ? entry.bytes : null,
            lastReadAt: textOf(entry.lastReadAt),
            archived: entry.archived === true,
          };
    },
  );
  if (
    record === null ||
    step === null ||
    reason === null ||
    after === null ||
    first === undefined
  ) {
    return null;
  }
  return {
    step,
    documents: [first, ...rest],
    routes: readEach(record.routes, (route) => {
      const label = textOf(route.label);
      const was = textOf(route.was);
      const becomes = textOf(route.becomes);
      return label === null || was === null || becomes === null
        ? null
        : { label, was, becomes };
    }),
    reason,
    replacedBy: replacementOf(record.replacedBy),
    lost: textOf(record.lost),
    checks: readEach(record.checks, (check): StepCheck | null => {
      const label = textOf(check.label);
      return label === null
        ? null
        : {
            label,
            items: readEach(check.items, (item) => {
              const text = textOf(item.text);
              return text === null ? null : { text, warn: item.warn === true };
            }),
            unseen: textOf(check.unseen),
          };
    }),
    after,
  };
}

/** The step a request row asks about, or null for any other request. */
export function knowledgeStepOfRow(payload: unknown): KnowledgeStep | null {
  return knowledgeStepOf(recordOf(recordOf(payload)?.input)?.knowledge);
}

/** What the card asks, after "<who> wants to". */
export function knowledgeAskWords({ step, documents }: KnowledgeStep): string {
  const what =
    documents.length === 1 ? 'a document' : `${documents.length} documents`;
  switch (step) {
    case 'move':
    case 'archive':
    case 'restore':
      return `${step} ${what}`;
    case 'rename':
      return 'change a document’s short name';
    case 'delete':
      return `delete ${what} for good`;
    case 'index':
      return `list ${what} in every new chat`;
    case 'search_only':
      return `stop listing ${what} in new chats`;
    case 'restore_version':
      return 'bring back an earlier version';
  }
}

/** What a knowledge card is about: its one document's title, or how many there are. */
export function knowledgeSubject({ documents }: KnowledgeStep): string {
  return documents.length === 1
    ? documents[0].title
    : `${documents.length} documents`;
}

/** The same ask for a list's row, which names the document: "archive Release steps". */
export function knowledgeAskLine(step: KnowledgeStep): string {
  const about = knowledgeSubject(step);
  switch (step.step) {
    case 'rename':
      return `change the short name of ${about}`;
    case 'restore_version':
      return `bring back an earlier version of ${about}`;
    case 'delete':
      return `delete ${about} for good`;
    case 'index':
      return `list ${about} in every new chat`;
    case 'search_only':
      return `stop listing ${about} in new chats`;
    default:
      return `${step.step} ${about}`;
  }
}

const DONE: Readonly<Record<KnowledgeStepKind, string>> = {
  move: 'You moved',
  rename: 'You renamed',
  archive: 'You archived',
  restore: 'You restored',
  delete: 'You deleted for good',
  index: 'You listed in new chats',
  search_only: 'You stopped listing',
  restore_version: 'You brought back an earlier version',
};

/** Whether declining the step leaves the document as it is, which its button says as Keep. */
export function knowledgeKeeps({ step }: KnowledgeStep): boolean {
  return step === 'archive' || step === 'delete';
}

/** What the user did with the card; `written` is whether the step went through. */
export function knowledgeVerbOf(
  step: KnowledgeStep,
  approved: boolean,
  written: boolean,
): string {
  if (!approved) {
    return knowledgeKeeps(step) ? 'You kept' : 'You declined';
  }
  return written ? DONE[step.step] : 'You approved';
}

const ANSWER_CLASS = 'text-[15px] leading-[1.4] text-foreground wrap-anywhere';
const GLYPH_CLASS = 'flex h-[21px] shrink-0 items-center [&_svg]:size-[15px]';

function Answer({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="knowledge-step-answer"
      className="flex min-w-0 flex-col gap-[2px] sm:grid sm:grid-cols-[124px_minmax(0,1fr)] sm:gap-x-[12px]">
      <dt
        className={cn(
          SECTION_LABEL_CLASS,
          'wrap-anywhere sm:min-h-[21px] sm:items-start sm:leading-[21px]',
        )}>
        {label}
      </dt>
      <dd className="m-0 min-w-0">{children}</dd>
    </div>
  );
}

function AgentWords({ text }: { text: string }): React.JSX.Element {
  return (
    <ClampedText
      text={text}
      lines={4}
      slot="knowledge-step-words"
      className={ANSWER_CLASS}
    />
  );
}

function Replacement({
  value,
}: {
  value: NonNullable<KnowledgeStep['replacedBy']> | null;
}): React.JSX.Element {
  if (value === null) {
    return <span className={ANSWER_CLASS}>Nothing</span>;
  }
  const Icon = value.kind === 'path' ? FileText : BookOpen;
  return (
    <span className="flex min-w-0 items-start gap-[8px]">
      <span className={cn(GLYPH_CLASS, 'text-muted-foreground')}>
        <Icon aria-hidden="true" />
      </span>
      <span
        className={cn(
          'min-w-0',
          ANSWER_CLASS,
          value.kind === 'path' && 'font-mono text-[13px] leading-[21px]',
        )}>
        {value.name}
      </span>
    </span>
  );
}

function CheckAnswer({ check }: { check: StepCheck }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-[4px]">
      <ul className="m-0 flex list-none flex-col gap-[6px] p-0">
        {check.items.map((item) => (
          <li
            key={item.text}
            data-warn={item.warn ? '' : undefined}
            className="flex min-w-0 items-start gap-[8px]">
            {item.warn ? (
              <span className={cn(GLYPH_CLASS, 'text-attention')}>
                <TriangleAlert aria-hidden="true" />
              </span>
            ) : null}
            <span className={cn('min-w-0', ANSWER_CLASS)}>{item.text}</span>
          </li>
        ))}
      </ul>
      {check.unseen === null ? null : (
        <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
          {check.unseen}
        </p>
      )}
    </div>
  );
}

const LINK_CLASS = cn(
  'ml-auto h-auto shrink-0 gap-[3px] p-0 text-[13px] text-foreground',
  PHONE_TOUCH_REACH_CLASS,
);
const TITLE_CLASS =
  'm-0 text-[16px] leading-[1.35] font-semibold text-foreground wrap-anywhere';

function Documents({
  step,
  gone,
}: {
  step: KnowledgeStep;
  gone: boolean;
}): React.JSX.Element {
  const open = useContext(KnowledgeOpenContext);
  const [all, setAll] = useState(false);
  const { documents } = step;
  const [only] = documents;
  const places = [...new Set(documents.map(({ place }) => place))];
  const place =
    step.step === 'move'
      ? null
      : places.length === 1
        ? only.place
        : `${places.length} places`;
  if (documents.length > 1) {
    const shown = all ? documents : documents.slice(0, DOCUMENTS_SHOWN);
    const more = documents.length - shown.length;
    return (
      <div className="flex min-w-0 flex-col gap-[4px]">
        <ul className="m-0 flex list-none flex-col gap-[4px] p-0">
          {shown.map(({ id, title }) => (
            <li key={id} className={TITLE_CLASS}>
              {title}
            </li>
          ))}
        </ul>
        <div className="flex min-w-0 items-center gap-[12px] text-[13px] leading-5 text-muted-foreground">
          <span className="min-w-0 wrap-anywhere">
            {[more > 0 ? `and ${more} more` : null, place]
              .filter((part) => part !== null)
              .join(' · ')}
          </span>
          {documents.length > DOCUMENTS_SHOWN ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              aria-expanded={all}
              className={LINK_CLASS}
              onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : 'Show all'}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  const facts = [
    place,
    formatBytes(only.bytes),
    only.archived
      ? 'archived'
      : only.lastReadAt === null
        ? 'never read'
        : `last read ${formatAgo(only.lastReadAt)}`,
  ].filter((fact) => fact !== null);
  return (
    <div className="flex min-w-0 flex-col gap-[4px]">
      <p data-slot="knowledge-step-title" className={TITLE_CLASS}>
        {only.title}
      </p>
      <div className="flex min-w-0 items-start gap-[12px] text-[13px] leading-5 text-muted-foreground">
        <span className="min-w-0 wrap-anywhere">{facts.join(' · ')}</span>
        {open === null || gone ? null : (
          <Button
            type="button"
            variant="link"
            size="sm"
            aria-label={`Open ${only.title}`}
            className={LINK_CLASS}
            onClick={() => open({ documentId: only.id })}>
            Open
            <ArrowUpRight aria-hidden="true" className="size-[14px]" />
          </Button>
        )}
      </div>
    </div>
  );
}

/** The body of a `knowledge_manage` card: which document, then a labelled answer to each thing the reader asks before the press. */
export function KnowledgeStepBody({
  step,
  requester,
  gone = false,
}: {
  step: KnowledgeStep;
  requester: string | null;
  /** The documents no longer exist, so none of them opens. */
  gone?: boolean;
}): React.JSX.Element {
  return (
    <div
      data-slot="knowledge-step"
      className="flex min-w-0 flex-col gap-[14px]">
      <Documents step={step} gone={gone} />
      <dl className="m-0 flex flex-col gap-[12px]">
        {step.routes.map((route) => (
          <Answer key={route.label} label={route.label}>
            <span
              className={cn(
                'flex min-w-0 flex-wrap items-center gap-x-[8px]',
                ANSWER_CLASS,
              )}>
              <span className="text-muted-foreground">{route.was}</span>
              <ArrowRight
                aria-label="becomes"
                className="size-[14px] shrink-0 text-muted-foreground"
              />
              <span className="font-semibold">{route.becomes}</span>
            </span>
          </Answer>
        ))}
        <Answer label={`Why, says ${requester ?? 'the agent'}`}>
          <AgentWords text={step.reason} />
        </Answer>
        {step.replacedBy === undefined ? null : (
          <Answer label="Replaced by">
            <Replacement value={step.replacedBy} />
          </Answer>
        )}
        {step.lost === null ? null : (
          <Answer label="What is lost">
            <AgentWords text={step.lost} />
          </Answer>
        )}
        {step.checks.map((check) => (
          <Answer key={check.label} label={check.label}>
            <CheckAnswer check={check} />
          </Answer>
        ))}
      </dl>
    </div>
  );
}

/** What the filled button does, in one sentence over the buttons. */
export function KnowledgeStepAfter({
  step,
}: {
  step: KnowledgeStep;
}): React.JSX.Element {
  return (
    <span
      data-slot="knowledge-step-after"
      className={cn(
        'block text-[13px] leading-[18px] text-pretty',
        step.step === 'delete' ? 'text-destructive' : 'text-foreground',
      )}>
      {step.after}
    </span>
  );
}
