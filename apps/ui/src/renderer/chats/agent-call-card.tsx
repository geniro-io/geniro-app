import { Bot } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';

import { ClampedText } from '../components/clamped-text';
import { MemberAvatar } from '../components/member-avatar';
import {
  GALLERY_ACTION_CLASS,
  TITLE_BESIDE_CONTROLS_CLASS,
  TranscriptCard,
  TranscriptCardBody,
  useCardCaption,
  useCardLayout,
  useDockedHeadClass,
  WRAPPED_HEAD_CLASS,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type { AgentCallRequest } from './agent-call-payload';
import { type CalledAgentView, calledAgentViewOf } from './agent-call-view';
import { AgentsApiContext } from './agents-api-context';
import { APPROVAL_PHRASE } from './approval-phrase';
import { plainMarkdownText } from './brief-text';
import { SHOW_MORE_TOGGLE_CLASS, ShowMoreLabel } from './clamped-markdown';
import { RunAgentsContext, SavedAgentsContext } from './run-agents-context';
import {
  type CardFold,
  cardFoldKey,
  SETTLED_LINE_CARD_CLASS,
  SettledCardHeader,
  settledSummary,
  useSettledFold,
} from './settled-fold';
import { HazardWarning, useHazardGate } from './text-hazard-gate';
import { useThreadOverride } from './thread-ui-memory';
import { useModelDisplayName } from './use-model-display-name';
import { useOneShotVerdict } from './use-one-shot-verdict';
import { CardVerdict, VerdictFooter } from './verdict-footer';

/**
 * An agent's `call_agent` waiting for a yes: who is called, what they are asked,
 * and — in a saved team's run — that the call adds them to the chat.
 */
export function AgentCallCard({
  request,
  requestId,
  options,
  verdict,
  verdictOption,
  verdictTime,
  expired,
  requester,
  headline,
  fold,
  onRespond,
}: {
  request: AgentCallRequest;
  requestId: string | null;
  /** What the daemon offers beside a one-time answer: calling this agent unasked from now on. */
  options: readonly { id: string; label: string; allow: boolean }[];
  verdict: boolean | null;
  verdictOption: string | null;
  verdictTime: string | null;
  expired: boolean;
  /** Who asks, as the card names it. */
  requester: string | null;
  headline?: React.ReactNode;
  fold?: CardFold;
  onRespond: Parameters<typeof useOneShotVerdict>[2];
}): React.JSX.Element {
  const run = useContext(RunAgentsContext);
  const saved = useContext(SavedAgentsContext);
  const view = calledAgentViewOf(request.agent, run, saved, verdict !== null);
  const joins = useHeldJoins(requestId, view.joins, verdict);
  const model = useModelDisplayName(
    useContext(AgentsApiContext),
    view.agentKind,
    view.model,
  );
  const { sending, respond } = useOneShotVerdict(verdict, expired, onRespond);
  const settledFold = useSettledFold(cardFoldKey(requestId), verdict, fold);
  const gallery = useCardLayout() === 'gallery';
  const gate = useHazardGate(
    `${request.agent} ${request.title ?? ''} ${request.message ?? ''}`,
  );
  const title = joins ? `Add ${view.name} to this chat?` : `Call ${view.name}?`;
  const facts = [
    view.role,
    model,
    joins
      ? `asked by ${requester ?? 'the agent'}`
      : view.approval === null
        ? null
        : APPROVAL_PHRASE[view.approval],
  ]
    .filter((fact) => fact !== null && fact !== '')
    .join(' · ');
  const verb =
    verdict === true
      ? joins
        ? 'You added'
        : 'You allowed'
      : joins
        ? 'You declined'
        : 'You didn’t allow';
  const grants = joins ? [] : options;
  return (
    <TranscriptCard
      needsYou={verdict === null && !expired}
      className={cn(settledFold.collapsed && SETTLED_LINE_CARD_CLASS)}>
      {headline}
      {settledFold.foldable ? (
        <SettledCardHeader
          fold={settledFold}
          outcome={verdict === true}
          summary={settledSummary(verb, verdictOption)}
          time={verdictTime}
          icon={<Face view={view} size={20} />}
          title={title}
          wraps
        />
      ) : (
        <CallHeading view={view} title={title} facts={facts} />
      )}
      {settledFold.collapsed ? null : (
        <TranscriptCardBody className="flex flex-col gap-[8px]">
          {settledFold.foldable && facts !== '' ? (
            <p className="m-0 text-[12px] text-muted-foreground">{facts}</p>
          ) : null}
          <HazardWarning hazards={gate.hazards} subject="this request" />
          <CallRequestText request={request} />
        </TranscriptCardBody>
      )}
      {settledFold.collapsed ? null : (
        <VerdictFooter
          verdict={verdict}
          expired={expired}
          sending={sending}
          gate={gate}
          respond={(allow) => respond(allow)}
          primaryLabel={joins ? 'Add' : 'Allow'}
          denyLabel={joins ? 'Not now' : 'Don’t allow'}
          optionButtons={
            grants.length === 0
              ? undefined
              : grants.map((option) => (
                  <Button
                    key={option.id}
                    type="button"
                    variant="secondary"
                    className={cn(
                      'min-w-0 max-w-full',
                      gallery && GALLERY_ACTION_CLASS,
                    )}
                    title="Calls this agent without asking for the rest of this chat."
                    disabled={option.allow && gate.blocksApprove}
                    onClick={() =>
                      respond(option.allow, undefined, undefined, option.id)
                    }>
                    <span className="truncate">{option.label}</span>
                  </Button>
                ))
          }
          verdictLine={
            <CardVerdict
              outcome={verdict === true}
              verb={verb}
              detail={verdictOption}
              time={verdictTime}
            />
          }
        />
      )}
    </TranscriptCard>
  );
}

/**
 * Whether the card asks to add the agent, as it read while it waited: an agent
 * it added is a member by the time it is answered.
 */
function useHeldJoins(
  requestId: string | null,
  joins: boolean,
  verdict: boolean | null,
): boolean {
  const [held, hold] = useThreadOverride(
    requestId === null ? undefined : `joins:${requestId}`,
  );
  useEffect(() => {
    if (verdict === null && held !== joins) {
      hold(joins);
    }
  }, [verdict, held, joins, hold]);
  return verdict === null ? joins : (held ?? joins);
}

function Face({
  view,
  size,
}: {
  view: CalledAgentView;
  size: 20 | 28;
}): React.JSX.Element {
  if (view.face === null) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex shrink-0 items-center justify-center rounded-full bg-accent text-muted-foreground',
          size === 20 ? 'size-[20px]' : 'size-[28px]',
        )}>
        <Bot className="size-[14px]" />
      </span>
    );
  }
  return (
    <MemberAvatar
      name={view.name}
      avatar={view.face.avatar}
      colorKey={view.face.colorKey}
      size={size}
    />
  );
}

/** The card's two lines: the question, and who would answer it. */
function CallHeading({
  view,
  title,
  facts,
}: {
  view: CalledAgentView;
  title: string;
  facts: string;
}): React.JSX.Element {
  const caption = useCardCaption();
  const dockedHead = useDockedHeadClass();
  return (
    <>
      <div
        data-slot="agent-call-heading"
        className={cn(
          'flex min-w-0 items-center gap-[10px] px-[12px] pt-[12px] pb-[8px]',
          dockedHead,
          WRAPPED_HEAD_CLASS,
        )}>
        <Face view={view} size={28} />
        <div
          className={cn(
            'min-w-0 flex-1 max-sm:before:h-[20px]',
            TITLE_BESIDE_CONTROLS_CLASS,
          )}>
          <div className="text-[14px] leading-[20px] font-semibold break-words">
            {title}
          </div>
          {facts === '' ? null : (
            <div
              className="truncate text-[12px] leading-[17px] text-muted-foreground max-sm:whitespace-normal"
              title={facts}>
              {facts}
            </div>
          )}
        </div>
      </div>
      {caption === null || caption === undefined ? null : (
        <div className="px-[12px] pb-[8px] text-[12px] text-muted-foreground">
          {caption}
        </div>
      )}
    </>
  );
}

/** The request in the agent's words: its short title, and the whole message a press away. */
function CallRequestText({
  request,
}: {
  request: AgentCallRequest;
}): React.JSX.Element {
  const [whole, setWhole] = useState(false);
  const message =
    request.message === null ? null : plainMarkdownText(request.message).trim();
  if (request.title === null) {
    return message === null || message === '' ? (
      <></>
    ) : (
      <ClampedText text={message} lines={3} slot="agent-call-message" />
    );
  }
  const more = message !== null && message !== '' && message !== request.title;
  return (
    <div className="flex min-w-0 flex-col items-start gap-[4px]">
      <p className="m-0 min-w-0 max-w-full break-words">{request.title}</p>
      {more ? (
        <>
          {whole ? (
            <p
              data-slot="agent-call-message"
              className="m-0 max-h-[240px] w-full overflow-y-auto break-words whitespace-pre-wrap text-muted-foreground">
              {message}
            </p>
          ) : null}
          <button
            type="button"
            aria-expanded={whole}
            className={cn(
              SHOW_MORE_TOGGLE_CLASS,
              PHONE_TOUCH_REACH_CLASS,
              'rounded-md text-xs font-medium focus-outline',
            )}
            onClick={() => setWhole(!whole)}>
            <ShowMoreLabel expanded={whole} more="Show the whole request" />
          </button>
        </>
      ) : null}
    </div>
  );
}
