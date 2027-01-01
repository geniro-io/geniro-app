import { KeyRound } from 'lucide-react';

import { ClampedText } from '../components/clamped-text';
import { EventRow } from '../components/transcript-card';
import {
  allowsPhrase,
  type PermissionGiven,
  type ThreadPermission,
  untilWords,
} from './permission-payload';
import { formatClockTime } from './relative-time';

function timeOf(at: string | null): React.ReactNode {
  return at === null ? null : <time>{formatClockTime(at)}</time>;
}

/** The manager's chat: what the user's words just allowed, and until when. */
export function PermissionGivenRow({
  given,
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
        {given.threads === 1 ? '1 chat has' : `${given.threads} chats have`}{' '}
        your permission{' '}
        <span className="whitespace-nowrap">
          until {untilWords(given.until, Date.parse(at))}
        </span>
      </b>
      <span className="block">{allowsPhrase(given.allows)}</span>
    </EventRow>
  );
}

/** A thread's own chat: what the user allowed it through the manager, or took back. */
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
      className={ended ? undefined : 'mb-[6px]'}
      time={timeOf(at)}>
      <b>
        {ended ? 'You ended your permission' : 'Your permission, via Manager, '}
        {ended ? null : (
          <span className="whitespace-nowrap">
            until {untilWords(until, at === null ? Date.now() : Date.parse(at))}
          </span>
        )}
      </b>
      {ended ? null : (
        <ClampedText text={`“${words}”`} lines={2} slot="permission-words" />
      )}
    </EventRow>
  );
}
