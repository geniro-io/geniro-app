import { PenLine } from 'lucide-react';

import { ErrorBanner } from '../components/error-banner';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { folderName } from './directory-select';
import type { RunConfigDraft } from './run-config';

/** Where a new chat was to start and with what, as its page stood. */
export interface NewChatPlace {
  setup: RunConfigDraft;
  /** Whether the project was picked for the chat, or is its folder's own. */
  projectSource: 'config' | 'manual' | 'folder';
  projectName: string | null;
  teamName: string | null;
  /** Whether the folder is another than the project's own. */
  otherFolder: boolean;
}

/** Why a new chat was not made. */
export interface UnsentReason {
  said: string;
  detail: string | null;
  /** The answer was lost: the daemon may have taken it. */
  lost: boolean;
}

/** A new chat's text kept apart from the new-chat box, with the place it was written for. */
export interface UnsentMessage {
  /** The draft that holds its text and pictures. */
  box: string;
  text: string;
  place: NewChatPlace;
  /** Null for a draft that was never sent, set aside to open another. */
  reason: UnsentReason | null;
}

export interface GoneFromPlace {
  project: boolean;
  team: boolean;
  agent?: boolean;
}

/** `Dev team in Shop · main`, or null for a place with no folder yet. */
function placeWords({
  setup,
  projectName,
  teamName,
  otherFolder,
}: NewChatPlace): string | null {
  const folder = setup.cwd === '' ? null : folderName(setup.cwd);
  const where = [
    projectName ?? folder,
    projectName !== null && otherFolder ? folder : null,
    setup.branch,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  if (teamName === null) {
    return where === '' ? null : where;
  }
  return where === '' ? teamName : `${teamName} in ${where}`;
}

const PLACE_KEPT: GoneFromPlace = { project: false, team: false };

/** What became of the text, naming the place it was written for. */
export function unsentWords(
  { place, reason }: Pick<UnsentMessage, 'place' | 'reason'>,
  gone: GoneFromPlace = PLACE_KEPT,
): string {
  const words = placeWords(place);
  const name = `${reason === null ? 'Draft' : 'Message'}${words === null ? '' : ` ${reason === null ? 'for' : 'to'} ${words}`}`;
  const said =
    reason === null
      ? `${name} is set aside.`
      : reason.lost
        ? `${name} may not have been sent: Geniro didn't answer.${gone.project || gone.team || gone.agent ? '' : " Sending it again won't send it twice."}`
        : `${name} was not sent: ${sentence(reason.said)}`;
  const missing = [
    gone.project ? 'project' : null,
    gone.team ? 'team' : null,
    gone.agent ? 'agent' : null,
  ].filter((part) => part !== null);
  return missing.length === 0
    ? said
    : `${said} The ${missing.join(' and the ')} no longer exist${missing.length === 1 ? 's' : ''}.`;
}

/** Why a message whose team or project was deleted waits, and what lets it go. */
export function goneRecipientWords({
  team,
  project,
}: {
  team: string | null;
  project: string | null;
}): string {
  if (team !== null && project !== null) {
    return `${team} and ${project} no longer exist. Choose who answers, and a project or folder, to send this.`;
  }
  return team !== null
    ? `${team} no longer exists. Choose who answers to send this.`
    : `${project} no longer exists. Choose a project or folder to send this.`;
}

/** Why a message waits on a team or agent whose file does not load. */
export function brokenRecipientWords({
  name,
  reason,
}: {
  name: string;
  reason: string;
}): string {
  return `${name} does not load: ${sentence(reason)} Fix its file, or choose who answers.`;
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * The new chats that were not made, each a strip with the way back to the
 * place it was written for. Their text enters the box on a press only: a new
 * chat may be for another project by then.
 */
export function UnsentMessages({
  messages,
  goneFrom,
  onOpen,
  onDelete,
}: {
  messages: readonly UnsentMessage[];
  goneFrom: (place: NewChatPlace) => GoneFromPlace;
  onOpen: (message: UnsentMessage) => void;
  onDelete: (message: UnsentMessage) => void;
}): React.JSX.Element | null {
  if (messages.length === 0) {
    return null;
  }
  return (
    <ul
      data-slot="unsent-messages"
      aria-label="Messages not sent"
      className={cn(
        'm-0 flex list-none flex-col gap-[6px] p-0',
        messages.length > 2 && 'max-h-[184px] overflow-y-auto',
      )}>
      {messages.map((message) => (
        <li key={message.box}>
          <ErrorBanner
            message={unsentWords(message, goneFrom(message.place))}
            tone={message.reason === null ? 'warning' : 'error'}
            icon={message.reason === null ? <PenLine /> : undefined}
            announce="status"
            detail={
              [message.text, message.reason?.detail]
                .filter(Boolean)
                .join('\n\n') || null
            }
            action={
              <span className="flex items-center gap-[12px]">
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className={cn('h-5 p-0 text-xs', PHONE_TOUCH_REACH_CLASS)}
                  title="Back to the new chat it was written for"
                  onClick={() => onOpen(message)}>
                  Open
                </Button>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className={cn(
                    'h-5 p-0 text-xs text-muted-foreground',
                    PHONE_TOUCH_REACH_CLASS,
                  )}
                  title="Delete this text"
                  onClick={() => onDelete(message)}>
                  Delete
                </Button>
              </span>
            }
          />
        </li>
      ))}
    </ul>
  );
}
