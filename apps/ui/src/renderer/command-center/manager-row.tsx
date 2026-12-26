import { RadioTower } from 'lucide-react';

import { plainPreview } from '../chats/brief-text';
import { formatRelativeTime } from '../chats/relative-time';
import {
  isWorkingRunStatus,
  RunStatusIcon,
  threadRowPhrase,
  threadWaitsOf,
} from '../chats/run-status';
import { useLiveValueFact } from '../components/live-value';
import { NavListItem } from '../components/nav-list-item';
import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { MANAGER_TITLE } from './card-view';
import type { InboxStore } from './inbox-store';
import { managerStatusOf } from './manager-status';

/**
 * The manager's row, first in the chat list under every filter. It waits on the
 * user only for what the manager itself asks: a thread's question it relays
 * stands on that thread's row.
 */
export function ManagerRow({
  store,
  active,
  onActivate,
}: {
  store: InboxStore;
  active: boolean;
  onActivate: () => void;
}): React.JSX.Element {
  const row = useLiveValueFact(store.view, (view) => view.manager);
  const run = row?.run ?? null;
  const need = row?.need ?? null;
  const status =
    run === null
      ? null
      : managerStatusOf({
          ...run,
          awaiting: need === null ? null : run.awaiting,
        });
  const working = status?.kind ?? null;
  const at = run === null ? null : (run.lastActivityAt ?? run.createdAt);
  const phrase =
    run === null || working === null
      ? null
      : threadRowPhrase({
          ...threadWaitsOf(run),
          status: working,
          awaiting: null,
          activity: run.activity,
        });
  const words =
    run === null
      ? 'Messages your threads and starts new ones'
      : (phrase ??
        (run.lastMessage ? plainPreview(run.lastMessage) : 'Nothing said yet'));
  return (
    <NavListItem
      active={active}
      className={cn(
        'group mx-[6px] gap-[2px] rounded-lg px-[10px] py-[7px] select-none hover:bg-card',
        active && 'bg-accent hover:bg-accent',
      )}
      activateLabel={MANAGER_TITLE}
      attention={need !== null}
      data={{ 'data-slot': 'manager-row' }}
      onActivate={onActivate}>
      <Row gap={2} className="min-h-[22px]">
        <span className="flex w-[14px] shrink-0 items-center justify-center">
          {working !== null ? (
            <RunStatusIcon status={working} className="size-[12px]" />
          ) : (
            <RadioTower
              aria-hidden="true"
              className="size-[14px] text-muted-foreground"
            />
          )}
        </span>
        <RowText
          className={cn(
            'flex-1 text-[13px] font-medium text-foreground',
            active && 'font-semibold',
          )}>
          {MANAGER_TITLE}
        </RowText>
        {at === null ||
        (working !== null && isWorkingRunStatus(working)) ? null : (
          <time
            dateTime={at}
            className="shrink-0 text-[11.5px] whitespace-nowrap text-muted-foreground tabular-nums">
            {formatRelativeTime(at)}
          </time>
        )}
      </Row>
      <Row
        gap={1.5}
        className="min-h-[16px] pl-[22px] text-[12px] text-muted-foreground">
        <RowText className="flex-1">
          {need !== null && need.word !== null ? (
            <NeedWords word={need.word} text={need.text} />
          ) : (
            <>
              {(row?.agentLabel ?? null) === null ? null : (
                <>{row?.agentLabel} · </>
              )}
              {words}
            </>
          )}
        </RowText>
      </Row>
    </NavListItem>
  );
}

/** What a row's second line says while something waits: what to do, then what about. */
export function NeedWords({
  word,
  text,
}: {
  word: string;
  text: string | null;
}): React.JSX.Element {
  return (
    <span data-slot="need-words">
      <b className="font-semibold text-foreground">{word}</b>
      {text === null || text === '' ? null : <> · {text}</>}
    </span>
  );
}
