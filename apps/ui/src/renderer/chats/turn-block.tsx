import { ChevronRight } from 'lucide-react';
import { memo, useContext } from 'react';

import { MemberAvatar } from '../components/member-avatar';
import { cn } from '../components/ui/utils';
import { ApprovalRequestBodyContext } from './approval-request-body';
import { useWorkFold } from './block-shell';
import { CallActivityBlock, CallBlock, ContinuedBelowMark } from './call-block';
import { ContextFigures, MemberTurnReadingContext } from './context-figures';
import { EntryCard } from './entry-card';
import { jumpAnchorProps } from './jump-target';
import { liveRowKind, ThoughtFor, thoughtLeadOf } from './live-row';
import { MarkdownContent, MESSAGE_TEXT_CLASS } from './markdown-content';
import {
  reasoningRunFoldKey,
  type ReasoningRunPiece,
  runThoughtMs,
  withReasoningRuns,
} from './reasoning-runs';
import { formatClockTime } from './relative-time';
import { SubagentBlock } from './subagent-block';
import { NestedThreadContext } from './subagent-context';
import {
  ReasoningHeadings,
  reasoningHeadings,
  ReasoningRunFold,
  ThinkingDisclosure,
} from './thinking-block';
import { ThreadUiMemoryContext } from './thread-ui-memory';
import { ToolGroup } from './tool-group';
import {
  type CallBlockEntry,
  entryStartSeq,
  isCardEntry,
  type TranscriptEntry,
  type TurnBlockEntry,
  turnBlockFigures,
} from './transcript-groups';
import {
  payloadString,
  TranscriptItem,
  type TranscriptNodeMeta,
} from './transcript-item';
import { JUMP_MARK_CLASS, TranscriptRow } from './transcript-row';
import { formatDuration } from './turn-duration';
import { JumpMarkContext } from './use-transcript-jump';

/** A framed member block's avatar, the gap after it, and the inset of its card they make. */
export const MEMBER_AVATAR_SIZE = 24;
const MEMBER_AVATAR_GAP = 12;
export const MEMBER_COLUMN_INSET = MEMBER_AVATAR_SIZE + MEMBER_AVATAR_GAP;

/**
 * One agent's contiguous run of work as ONE avatar-framed block — the
 * geniro thread story: the agent's starting message, its tool groups and
 * communication cards, and its closing result all live in a single card,
 * with the `sender · time` metadata line under it.
 *
 * In a SINGLE-AGENT chat that frame is dropped entirely (`soloAgent`): with
 * one participant there is nobody to disambiguate, so an avatar and a repeated
 * `claude · 18:43` line under every turn are pure noise. The agent's words then
 * sit bare in the flow, the way a CLI prints them; turn boundaries still read
 * from the `turn_complete` divider between them. The user's own messages keep
 * their bubble either way — the conversation still has two sides.
 */
export const TurnBlock = memo(function TurnBlock({
  block,
  nodes,
  chatAgentName,
  soloAgent = false,
}: {
  block: TurnBlockEntry;
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
  chatAgentName?: string | null;
  /** The run has exactly one agent — drop the identity frame. */
  soloAgent?: boolean;
}): React.JSX.Element {
  const nested = useContext(NestedThreadContext);
  const runId = useContext(ThreadUiMemoryContext);
  const readMemberTurn = useContext(MemberTurnReadingContext);
  const approvalRequestBody = useContext(ApprovalRequestBodyContext);
  const folded = useWorkFold({
    memoryKey: `turn-block:${block.id}`,
    collapsible: true,
    defaultOpen: false,
  });
  const name =
    (block.memberId === null
      ? (chatAgentName ?? null)
      : (nodes?.get(block.memberId)?.name ?? block.memberId)) ?? 'agent';
  /**
   * A delegate's work, said out loud on the BLOCK.
   *
   * It has to be here rather than on the rows: `renderInner` draws a message
   * itself, so `TranscriptItem`'s own `sub-agent` caption is never reached for
   * anything inside a block — and every assistant message is inside one. The
   * whole block is one thread (the fold splits on exactly this), so one label
   * says it once instead of repeating on every row.
   *
   * Withheld inside a sub-agent ENCLOSURE, which names the delegate in its own
   * header: there the caption is the same fact stated twice, one line apart.
   */
  const subagentLabel =
    block.subagentId === null || nested ? null : (
      <span
        data-role="subagent-label"
        className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase opacity-70">
        sub-agent
      </span>
    );
  const mark = useContext(JumpMarkContext);
  /**
   * Each row of the block as a place a jump can land (`data-row-seq`), marked
   * the way the transcript marks its own rows — a turn runs to hundreds of
   * rows, and landing on its first would leave the hit a screen below.
   * A `TranscriptRow`, whose `empty:hidden` keeps a row that draws nothing
   * out of the column's gaps.
   */
  const renderRow = (piece: ReasoningRunPiece): React.ReactNode => {
    if (piece.type === 'reasoning-run') {
      const seq = piece.entries[0]!.item.seq;
      return (
        <TranscriptRow
          key={piece.id}
          className={cn(mark?.key === `row:${seq}` && JUMP_MARK_CLASS)}
          {...jumpAnchorProps('row', seq, `row:${seq}`)}>
          <ReasoningRunFold
            headings={piece.headings}
            memoryKey={reasoningRunFoldKey(piece)}
          />
          <ThoughtFor ms={runThoughtMs(piece)} />
        </TranscriptRow>
      );
    }
    const entry = piece;
    const drawn = renderInner(entry);
    if (drawn === null) {
      return null;
    }
    const seq = entryStartSeq(entry);
    return (
      <TranscriptRow
        key={entry.type === 'item' ? entry.item.id : entry.id}
        className={cn(mark?.key === `row:${seq}` && JUMP_MARK_CLASS)}
        {...jumpAnchorProps('row', seq, `row:${seq}`)}>
        {drawn}
      </TranscriptRow>
    );
  };
  const renderUnits = (
    entries: readonly TranscriptEntry[],
  ): React.ReactNode[] => {
    const out: React.ReactNode[] = [];
    let calls: CallBlockEntry[] = [];
    const flush = (): void => {
      const first = calls[0];
      if (first === undefined) {
        return;
      }
      const seq = entryStartSeq(first);
      out.push(
        <TranscriptRow
          key={`call-activity:${first.id}`}
          className={cn(mark?.key === `row:${seq}` && JUMP_MARK_CLASS)}
          {...jumpAnchorProps('row', seq, `row:${seq}`)}>
          <CallActivityBlock
            blocks={calls}
            nodes={nodes}
            chatAgentName={chatAgentName}
          />
        </TranscriptRow>,
      );
      calls = [];
    };
    for (const piece of withReasoningRuns(entries)) {
      if (piece.type === 'call-block') {
        calls.push(piece);
        continue;
      }
      flush();
      out.push(renderRow(piece));
    }
    flush();
    return out;
  };
  const renderInner = (entry: TranscriptEntry): React.ReactNode => {
    if (entry.type === 'tools') {
      return <ToolGroup key={entry.id} group={entry} nodes={nodes} />;
    }
    if (entry.type === 'call-block') {
      return (
        <CallBlock
          key={entry.id}
          block={entry}
          nodes={nodes}
          chatAgentName={chatAgentName}
        />
      );
    }
    if (entry.type === 'subagent-block') {
      return (
        <SubagentBlock
          key={entry.id}
          block={entry}
          nodes={nodes}
          chatAgentName={chatAgentName}
        />
      );
    }
    if (entry.type === 'turn-block') {
      return null; // turn blocks never nest — the fold is one level deep
    }
    if (isCardEntry(entry)) {
      return <EntryCard key={entry.id} entry={entry} />;
    }
    const item = entry.item;
    // The block IS the bubble: plain markdown text inside, no extra chrome.
    // data-role keeps the transcript's stable test/query hooks per kind.
    if (item.kind === 'message') {
      return (
        <div key={item.id} data-role="assistant">
          <MarkdownContent
            content={payloadString(item.payload, 'text') ?? ''}
            className={MESSAGE_TEXT_CLASS}
          />
        </div>
      );
    }
    if (item.kind === 'reasoning') {
      // A LIVE row (a reasoning stretch, or the agent working silently) owns
      // its own clock and draws itself — it carries no text to flatten here,
      // and rendering it bare would print an empty line. Only DURABLE
      // reasoning text takes the inline path.
      if (liveRowKind(item.payload) !== null) {
        return <TranscriptItem key={item.id} item={item} nodes={nodes} />;
      }
      // The SAME fold the standalone bubble uses — one disclosure shared, two
      // bodies, because a turn block renders reasoning as markdown and the
      // bubble prints it verbatim. Sharing the body instead would make one of
      // them change how it draws prose.
      const reasoning = payloadString(item.payload, 'text') ?? '';
      const headings = reasoningHeadings(reasoning);
      return (
        <div key={item.id} data-role="reasoning">
          {headings === null ? (
            <ThinkingDisclosure
              text={reasoning}
              lead={thoughtLeadOf(item.payload)}
              memoryKey={`thinking:${item.id}`}>
              <MarkdownContent
                content={reasoning}
                className={cn(
                  'text-muted-foreground italic',
                  MESSAGE_TEXT_CLASS,
                )}
              />
            </ThinkingDisclosure>
          ) : (
            <>
              <ReasoningHeadings headings={headings} />
              {thoughtLeadOf(item.payload)}
            </>
          )}
        </div>
      );
    }
    if (item.kind === 'approval_request') {
      return approvalRequestBody?.(item) ?? null;
    }
    return <TranscriptItem key={item.id} item={item} nodes={nodes} />;
  };
  // `nested` joins `soloAgent` here, and for a sharper reason than noise: inside
  // a sub-agent enclosure the frame does not merely repeat an identity, it
  // asserts the WRONG one. The avatar and the `claude · 15:28` line under it are
  // drawn from `block.nodeId`, which every delegate row carries as the
  // DELEGATING agent's — so a delegate's tool run was captioned as the chat
  // agent's own work, one line under a header naming the delegate.
  const settled = turnBlockFigures(block);
  const running =
    settled === null && block.open === true && block.memberId !== null
      ? (readMemberTurn?.(block.memberId) ?? null)
      : null;
  const figures =
    settled === null && running === null ? null : (
      <span
        data-slot="turn-figures"
        className="flex shrink-0 items-center gap-[8px] text-[12px] font-normal tracking-normal text-hint normal-case max-sm:[&_[data-slot=turn-figures-tokens]]:hidden">
        {settled?.durationMs ? (
          <span data-slot="turn-figures-duration" className="tabular-nums">
            {formatDuration(settled.durationMs)}
          </span>
        ) : null}
        <ContextFigures
          slot="turn-figures"
          runId={runId}
          memberId={block.memberId}
          contextTokens={
            settled?.contextTokens ?? running?.contextTokens ?? null
          }
          contextWindowTokens={
            settled?.contextWindowTokens ?? running?.contextWindowTokens ?? null
          }
          contextEstimated={
            settled?.contextEstimated ?? running?.contextEstimated ?? false
          }
          costUsd={settled?.costUsd ?? running?.runningCost?.costUsd ?? null}
          estimatedCostUsd={
            settled === null
              ? (running?.runningCost?.estimatedCostUsd ?? null)
              : null
          }
          runningCost={running?.runningCost ?? null}
          live={running !== null}
        />
      </span>
    );
  if (soloAgent || nested) {
    return (
      <div
        data-role="turn-block"
        data-solo="true"
        data-subagent={block.subagentId ?? undefined}
        className={cn(
          'flex w-full flex-col gap-2.5 text-sm leading-relaxed',
          // Set in from the main thread it was delegated from — the label
          // names it, the rule makes the run of rows read as one aside at a
          // glance rather than as the conversation continuing.
          //
          // Not inside an enclosure: there the CARD is that separation already,
          // and a second rule indents the delegate's rows within their own box.
          !nested &&
            block.subagentId !== null &&
            'border-l-2 border-border pl-3',
        )}>
        {subagentLabel}
        {renderUnits(block.entries)}
        {figures === null || nested ? null : figures}
      </div>
    );
  }
  // The block is TITLED, on the eyebrow the transcript's other agent cards
  // already wear (`MANAGER · ANSWERED → ENGINEER`, `Question for Manager`). It
  // carried its name only as a small `Engineer · 22:42` line UNDER the card, so
  // a block sandwiched between two titled cards read as an untitled box —
  // REPORTED as "strange design for engineer block without any title", on the
  // Engineer carrying on after its Manager answered — and on a long block the
  // name arrived a screen after the words it identified.
  const time = formatClockTime(block.createdAt);
  const continuesIn = block.continuesIn ?? null;
  const shut = continuesIn !== null && !folded.open;
  const identity = (
    <>
      <span className="min-w-0 truncate text-foreground/80">{name}</span>
      {subagentLabel === null ? null : (
        <>
          <span aria-hidden="true">·</span>
          {subagentLabel}
        </>
      )}
      {time ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="normal-case tabular-nums">{time}</span>
        </>
      ) : null}
    </>
  );
  const headerClass =
    'flex min-w-0 items-center gap-1.5 text-[11px] leading-4 font-medium tracking-wide text-muted-foreground uppercase';
  return (
    <div
      ref={folded.rootRef}
      data-role="turn-block"
      data-turn-block={block.id}
      data-continues-in={continuesIn ?? undefined}
      data-subagent={block.subagentId ?? undefined}
      className="flex w-full"
      style={{ gap: MEMBER_AVATAR_GAP }}>
      <MemberAvatar
        size={MEMBER_AVATAR_SIZE}
        name={name}
        colorKey={block.memberId ?? name}
        avatar={
          block.memberId === null
            ? undefined
            : nodes?.get(block.memberId)?.avatar
        }
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm leading-relaxed">
        {continuesIn === null ? (
          <div data-slot="turn-block-header" className={headerClass}>
            {identity}
            {figures === null ? null : (
              <span className="ml-auto shrink-0">{figures}</span>
            )}
          </div>
        ) : (
          <div data-slot="turn-block-header" className={headerClass}>
            <button
              type="button"
              data-slot="turn-block-toggle"
              aria-expanded={folded.open}
              aria-label={`${folded.open ? 'Fold' : 'Show'} the earlier part of ${name}'s turn`}
              onClick={folded.toggle}
              className="-ml-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left text-[11px] leading-4 font-medium uppercase transition-colors duration-fast hover:bg-accent/60 focus-outline active:bg-accent">
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  'size-[14px] shrink-0 transition-transform duration-fast',
                  folded.open && 'rotate-90',
                )}
              />
              {identity}
              {shut ? (
                <span
                  data-slot="turn-block-preview"
                  className="min-w-0 flex-1 basis-0 truncate font-normal tracking-normal normal-case">
                  {' — '}
                  {previewOf(block.entries)}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              data-slot="turn-block-continues"
              title="Show where this turn goes on"
              onClick={() => revealTurnBlock(continuesIn)}
              className="shrink-0 rounded-md px-1 text-[12px] font-normal tracking-normal normal-case transition-colors duration-fast hover:bg-accent focus-outline">
              <ContinuedBelowMark slot="turn-block-continued-where" />
            </button>
          </div>
        )}
        {shut ? null : renderUnits(block.entries)}
      </div>
    </div>
  );
});

/** One line of what a folded part of a turn said first, for its shut header. */
function previewOf(entries: readonly TranscriptEntry[]): string {
  for (const entry of entries) {
    if (entry.type === 'item' && entry.item.kind === 'message') {
      const text = (payloadString(entry.item.payload, 'text') ?? '').trim();
      if (text !== '') {
        return text.split('\n')[0]!;
      }
    }
  }
  return 'its earlier work';
}

/** Scroll the block a turn goes on in into view. */
function revealTurnBlock(id: string): void {
  document
    .querySelector(`[data-turn-block="${CSS.escape(id)}"]`)
    ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
