import { RadioTower } from 'lucide-react';
import { useContext } from 'react';

import { plainPreview } from '../chats/brief-text';
import {
  CHAT_ROW_CLASS,
  CHAT_ROW_GLYPH_CLASS,
  CHAT_ROW_LINE_CLASS,
  CHAT_ROW_SUB_CLASS,
  CHAT_ROW_TIME_CLASS,
  CHAT_ROW_TITLE_CLASS,
} from '../chats/chat-row-look';
import { formatRelativeTime } from '../chats/relative-time';
import { SavedAgentsContext } from '../chats/run-agents-context';
import {
  RunStatusIcon,
  threadRowPhrase,
  threadWaitsOf,
} from '../chats/run-status';
import { chatAgentOf } from '../chats/target-list';
import { useMinuteNow } from '../chats/use-minute-clock';
import { useLiveValueFact } from '../components/live-value';
import { NavListItem } from '../components/nav-list-item';
import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { MANAGER_TITLE } from './card-view';
import type { InboxStore } from './inbox-store';
import { managerStatusOf } from './manager-status';

/**
 * The manager's row, first in the chat list under every filter, and the head
 * of the Needs you card while one stands there. It waits on the
 * user only for what the manager itself asks: a thread's question it relays
 * stands on that thread's row.
 */
export function ManagerRow({
  store,
  active,
  beside = false,
  onActivate,
  heads = false,
  askedBelow = false,
}: {
  store: InboxStore;
  active: boolean;
  /** It stands in the half the keys do not go to. */
  beside?: boolean;
  onActivate: () => void;
  /** It is the head of the Needs you card, on that card's own surface. */
  heads?: boolean;
  /** The card under it is the manager's own, so the row does not say it again. */
  askedBelow?: boolean;
}): React.JSX.Element {
  const row = useLiveValueFact(store.view, (view) => view.manager);
  const run = row?.run ?? null;
  const need = askedBelow ? null : (row?.need ?? null);
  const status =
    run === null || askedBelow
      ? null
      : managerStatusOf({
          ...run,
          awaiting: need === null ? null : run.awaiting,
        });
  const working = status?.kind ?? null;
  const savedAgents = useContext(SavedAgentsContext);
  const agent =
    run === null
      ? null
      : chatAgentOf(
          run,
          savedAgents,
          'size-[16px] text-[8px] max-sm:size-[18px]',
        );
  const now = useMinuteNow();
  const agentLabel = agent?.name ?? row?.agentLabel ?? null;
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
      ? 'Runs your chats for you'
      : (phrase ??
        (run.lastMessage ? plainPreview(run.lastMessage) : 'Nothing said yet'));
  return (
    <NavListItem
      active={active}
      beside={beside}
      className={cn(
        CHAT_ROW_CLASS,
        heads &&
          'rounded-t-[12px] rounded-b-none shadow-none hover:bg-[color-mix(in_srgb,var(--card),var(--foreground)_3%)]',
        (active || beside) && 'bg-accent hover:bg-accent',
      )}
      activateClassName={
        heads ? 'focus-visible:ring-0 focus-outline-inset' : undefined
      }
      activateLabel={MANAGER_TITLE}
      data={{ 'data-slot': 'manager-row' }}
      onActivate={onActivate}>
      <Row gap={2} className={CHAT_ROW_LINE_CLASS}>
        <span className={CHAT_ROW_GLYPH_CLASS}>
          {working !== null ? (
            <RunStatusIcon status={working} className="size-[12px]" />
          ) : (
            (agent?.face ?? (
              <RadioTower
                aria-hidden="true"
                className="size-[14px] text-muted-foreground"
              />
            ))
          )}
        </span>
        <RowText
          className={cn(
            CHAT_ROW_TITLE_CLASS,
            'flex-1',
            (active || need !== null) && 'font-semibold',
          )}>
          {MANAGER_TITLE}
        </RowText>
        {at === null ? null : (
          <time dateTime={at} className={CHAT_ROW_TIME_CLASS}>
            {formatRelativeTime(at, now)}
          </time>
        )}
      </Row>
      <Row gap={1.5} className={CHAT_ROW_SUB_CLASS}>
        <RowText className="flex-1">
          {need !== null && need.word !== null ? (
            <NeedWords word={need.word} text={need.text} />
          ) : (
            <>
              {agentLabel === null ? null : <>{agentLabel} · </>}
              {words}
            </>
          )}
        </RowText>
      </Row>
    </NavListItem>
  );
}

/** What follows the word a sentence starts with; null for a sentence that does not say it. */
export function afterWord(word: string, text: string | null): string | null {
  return text !== null &&
    text.toLowerCase().startsWith(word.toLowerCase()) &&
    !/^[\p{L}\p{N}]/u.test(text.slice(word.length))
    ? text.slice(word.length)
    : null;
}

/** A row's second line: the word for its state, then one sentence, which never says the word again. */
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
      {afterWord(word, text) ??
        (text === null || text === '' ? null : <> · {text}</>)}
    </span>
  );
}
