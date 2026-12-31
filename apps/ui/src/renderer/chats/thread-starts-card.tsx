import { MessageSquarePlus, X } from 'lucide-react';
import { useContext, useEffect, useId, useMemo, useState } from 'react';

import { ErrorText } from '../components/error-text';
import { SettingsList } from '../components/settings-panel';
import { ShowAllButton, useShowAll } from '../components/show-all';
import { TranscriptCard } from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { daemonErrorCode, describeDaemonError } from '../daemon-api';
import { ExpiredFoot } from './answer-refusal';
import {
  type CardFold,
  cardFoldKey,
  SETTLED_LINE_CARD_CLASS,
  SettledCardHeader,
  settledSummary,
  useSettledFold,
} from './settled-fold';
import { StartGroupsContext, useStartGroup } from './start-groups';
import { ProjectDefaultTag, StartRow } from './start-row';
import { Detail, useOpenRows } from './team-portrait';
import { HazardWarning, useHazardGate } from './text-hazard-gate';
import {
  type AskedStart,
  startsAskWords,
  type ThreadStartsCard as AskedStarts,
} from './thread-starts-payload';
import { useOneShotVerdict } from './use-one-shot-verdict';
import { useWorkerWords } from './use-worker-words';
import { CardVerdict } from './verdict-footer';
import { VerdictForm } from './verdict-form';
import { useVerdictNote } from './verdict-note';
import { WorkerFace } from './worker-face';

/** Chats the card lists before "Show 8 more". */
const CHATS_SHOWN = 4;

/** How long an answer may be on its way before the card says why. */
const LATE_ANSWER_MS = 8_000;

function startLabel(count: number): string {
  return count <= 1
    ? 'Start'
    : count === 2
      ? 'Start both'
      : `Start all ${count}`;
}

function DontStart({
  title,
  busy,
  onPress,
}: {
  title: string;
  busy: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const label = `Don’t start ${title}`;
  return (
    <span className="flex h-[52px] shrink-0 items-center pr-[8px] max-sm:h-[58px] max-sm:pr-0">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="dont-start"
        aria-label={label}
        title={label}
        busy={busy}
        onClick={onPress}
        className={cn('text-muted-foreground', PHONE_TOUCH_TILE_CLASS)}>
        <X aria-hidden="true" />
      </Button>
    </span>
  );
}

/** An answer on its way, and why it takes long once it does. */
function SendingLine(): React.JSX.Element {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE_ANSWER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="m-0 text-xs text-muted-foreground">
      {late
        ? 'Still sending. Geniro isn’t answering yet; it gets your answer once it does.'
        : 'Sending…'}
    </p>
  );
}

/** The chats the card still speaks of: one put aside on any device leaves it. */
function useAskedStarts(
  { groupId, works }: AskedStarts,
  open: boolean,
): {
  left: readonly AskedStart[];
  leaving: ReadonlySet<string>;
  error: string | null;
  /** Null where no daemon stands behind the card. */
  dontStart: ((workId: string) => void) | null;
} {
  const store = useContext(StartGroupsContext);
  const { group } = useStartGroup(groupId);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const left =
    group === null
      ? works
      : works.filter(({ workId }) =>
          group.works.some(
            ({ id, state }) =>
              id === workId &&
              (open ? state === 'waiting' : state !== 'declined'),
          ),
        );
  const dontStart = (workId: string): void => {
    setError(null);
    setLeaving((held) => new Set([...held, workId]));
    void store
      ?.decline(groupId, workId)
      .catch((err: unknown) =>
        setError(
          daemonErrorCode(err) === 'START_ANSWERED'
            ? 'This card was already answered.'
            : describeDaemonError(err),
        ),
      )
      .finally(() =>
        setLeaving(
          (held) => new Set([...held].filter((other) => other !== workId)),
        ),
      );
  };
  return {
    left: left.length === 0 ? works : left,
    leaving,
    error,
    dontStart: store === null ? null : dontStart,
  };
}

/**
 * One question for every chat a turn of the Manager's asked to start. Start
 * begins all of them, the cross beside one puts that one aside, and a note
 * goes to the Manager with either answer.
 */
export function ThreadStartsCard({
  asked,
  verdict,
  verdictTime = null,
  note = null,
  expired,
  memoryKey,
  fold,
  onRespond,
}: {
  asked: AskedStarts;
  verdict: boolean | null;
  verdictTime?: string | null;
  note?: string | null;
  expired: boolean;
  memoryKey?: string;
  fold?: CardFold;
  onRespond: Parameters<typeof useOneShotVerdict>[2];
}): React.JSX.Element {
  const open = verdict === null && !expired;
  const {
    left: works,
    leaving,
    error,
    dontStart,
  } = useAskedStarts(asked, open);
  const { sending, respond } = useOneShotVerdict(verdict, expired, onRespond);
  const verdictNote = useVerdictNote(respond, memoryKey);
  const settledFold = useSettledFold(cardFoldKey(memoryKey), verdict, fold);
  const titleId = useId();
  const rows = useOpenRows(memoryKey);
  const { shown, expanded, setExpanded } = useShowAll(
    works,
    CHATS_SHOWN,
    memoryKey === undefined ? undefined : `start-chats:${memoryKey}`,
  );
  const wordsOf = useWorkerWords(works);
  const scanText = useMemo(
    () =>
      works
        .flatMap(({ title, brief, project, runsAs }) => [
          title,
          brief,
          project,
          runsAs.name,
        ])
        .join(' '),
    [works],
  );
  const gate = useHazardGate(scanText);
  const ask = startsAskWords(works);
  const question = `${ask.charAt(0).toUpperCase()}${ask.slice(1)}?`;
  const names = works.map(({ runsAs }) => runsAs.name).join(', ');
  const counted = `${works.length} ${works.length === 1 ? 'chat' : 'chats'}`;
  const verb = verdict === true ? `You started ${counted}` : 'You said not now';

  return (
    <TranscriptCard
      role="group"
      aria-labelledby={settledFold.collapsed ? undefined : titleId}
      aria-label={settledFold.collapsed ? names : undefined}
      data-slot="thread-starts-card"
      needsYou={open}
      className={cn(settledFold.collapsed && SETTLED_LINE_CARD_CLASS)}>
      <SettledCardHeader
        fold={settledFold}
        time={verdictTime}
        outcome={verdict === true}
        summary={settledSummary(verb, names)}
        icon={<MessageSquarePlus aria-hidden="true" />}
        title={<span id={titleId}>{question}</span>}
        wraps
      />
      {settledFold.collapsed ? null : (
        <div className="flex min-w-0 flex-col gap-[12px] px-[12px] pt-[6px] pb-[12px] text-[13px] max-sm:text-[15px]">
          <HazardWarning hazards={gate.hazards} subject="this card" />
          <SettingsList
            aria-label="Chats to start"
            className="overflow-hidden rounded-lg bg-background">
            {shown.map((work) => (
              <StartRow
                key={work.workId}
                slot="start-chat"
                stacks
                face={<WorkerFace runsAs={work.runsAs} />}
                name={work.runsAs.name}
                tag={work.runsAs.byDefault ? <ProjectDefaultTag /> : null}
                what={work.title}
                runsOn={wordsOf(work)}
                open={rows.isOpen(`chat:${work.workId}`)}
                onToggle={() => rows.toggle(`chat:${work.workId}`)}
                aside={
                  open && !sending && works.length > 1 && dontStart !== null ? (
                    <DontStart
                      title={work.title}
                      busy={leaving.has(work.workId)}
                      onPress={() => dontStart(work.workId)}
                    />
                  ) : null
                }>
                <Detail label="Task">
                  <span className="whitespace-pre-wrap">{work.brief}</span>
                </Detail>
              </StartRow>
            ))}
            {works.length > CHATS_SHOWN ? (
              <li className="flex min-w-0">
                <ShowAllButton
                  row
                  total={works.length}
                  limit={CHATS_SHOWN}
                  expanded={expanded}
                  onToggle={() => setExpanded(!expanded)}
                  noun="chats"
                  {...(expanded
                    ? {}
                    : { label: `Show ${works.length - CHATS_SHOWN} more` })}
                  className="px-[12px]"
                />
              </li>
            ) : null}
          </SettingsList>
          {error === null || !open ? null : (
            <ErrorText className="m-0 text-xs">{error}</ErrorText>
          )}
          {expired && verdict === null ? (
            <ExpiredFoot className="px-0 pb-0" />
          ) : sending ? (
            <SendingLine />
          ) : verdict === null ? (
            <VerdictForm
              note={verdictNote}
              gate={gate}
              approveLabel={startLabel(works.length)}
              approveHeld={leaving.size > 0}
              declineLabel="Not now"
              declineVariant="secondary"
              placeholder="Add a note"
            />
          ) : (
            <CardVerdict
              outcome={verdict}
              verb={verb}
              time={verdictTime}
              note={note}
            />
          )}
        </div>
      )}
    </TranscriptCard>
  );
}
