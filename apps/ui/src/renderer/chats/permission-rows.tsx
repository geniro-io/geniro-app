import { KeyRound } from 'lucide-react';

import { ClampedText } from '../components/clamped-text';
import { EventRow } from '../components/transcript-card';
import {
  type PermissionEnded,
  type PermissionGiven,
  type ThreadPermission,
  untilWords,
} from './permission-payload';
import { formatClockTime } from './relative-time';

function timeOf(at: string | null): React.ReactNode {
  return at === null ? null : <time>{formatClockTime(at)}</time>;
}

const chatsWord = (count: number): string =>
  count === 1 ? '1 chat' : `${count} chats`;

/** The manager's chat: how many chats the user just let go on without them, and until when. */
export function PermissionGivenRow({
  given: { threads, until },
  at,
}: {
  given: PermissionGiven;
  at: string;
}): React.JSX.Element {
  return (
    <EventRow
      data-slot="permission-given"
      icon={<KeyRound aria-hidden="true" />}
      wraps
      time={timeOf(at)}>
      <b>
        You let {chatsWord(threads)} go on without you{' '}
        <span className="whitespace-nowrap">
          until {untilWords(until, Date.parse(at))}
        </span>
      </b>
    </EventRow>
  );
}

/** The manager's chat: what the user allowed chats is over. */
export function PermissionEndedRow({
  ended: { threads, title, by, unheard },
  at,
}: {
  ended: PermissionEnded;
  at: string;
}): React.JSX.Element {
  const whose = title === null ? chatsWord(threads) : `“${title}”`;
  return (
    <EventRow
      data-slot="permission-ended"
      icon={<KeyRound aria-hidden="true" />}
      wraps
      time={timeOf(at)}>
      <b>
        {by === 'user'
          ? `You ended your permission for ${whose}`
          : `Your permission for ${whose} ran out`}
      </b>
      {unheard ? ' before the server heard that you had ended it' : null}
    </EventRow>
  );
}

/** A thread's own chat: what the user allowed it through the manager, or that it is over. */
export function ThreadPermissionRow({
  permission: { words, until, ended },
  at,
}: {
  permission: ThreadPermission;
  at: string | null;
}): React.JSX.Element {
  return (
    <EventRow
      data-slot="thread-permission"
      icon={<KeyRound aria-hidden="true" />}
      wraps
      className={ended === null ? 'mb-[6px]' : undefined}
      time={timeOf(at)}>
      {ended === null ? (
        <>
          <b>
            Your permission, via Manager,{' '}
            <span className="whitespace-nowrap">
              until{' '}
              {untilWords(until, at === null ? Date.now() : Date.parse(at))}
            </span>
          </b>
          <ClampedText text={`“${words}”`} lines={2} slot="permission-words" />
        </>
      ) : (
        <b>
          {ended === 'user'
            ? 'You ended your permission'
            : 'Your permission ran out'}
        </b>
      )}
    </EventRow>
  );
}
