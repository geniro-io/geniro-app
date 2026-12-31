/** `unsent`: a Reply that did not go out, on a thread nothing else lists. */
export type InboxCardKind = 'decision' | 'finished' | 'failed' | 'unsent';

export type InboxAction =
  'reply' | 'archive' | 'unarchive' | 'retry' | 'go-to-thread' | 'dismiss';

export interface InboxCardState {
  kind: InboxCardKind;
  archived: boolean;
}

/** One row: the main press, the rest in order, then the press at the row's end. */
export interface InboxActions {
  primary: InboxAction | null;
  row: InboxAction[];
  /** Kept behind the row's ⋯ menu, which stands before the row's last press. */
  more: InboxAction[];
}

function orderOf({ kind, archived }: InboxCardState): InboxAction[] {
  if (archived) {
    return ['unarchive', 'reply', 'dismiss'];
  }
  switch (kind) {
    case 'unsent':
      return ['reply', 'dismiss'];
    case 'failed':
      return ['retry', 'reply', 'archive', 'dismiss'];
    case 'decision':
      return ['reply', 'dismiss', 'archive'];
    case 'finished':
      return ['reply', 'archive', 'dismiss'];
  }
}

const IN_PHONE_ROW: ReadonlySet<InboxAction> = new Set([
  'reply',
  'go-to-thread',
]);
const ARCHIVE_IN_PHONE_ROW: ReadonlySet<InboxAction> = new Set(['archive']);

/**
 * What a card about a chat offers. Archive puts the chat away and `dismiss`
 * (Hide, or Got it on a decision) only the card, so they are never one press.
 * On a phone the row keeps the main press, Reply and the way into the chat;
 * where Reply leads and the chat can be archived, Archive stands in the way's
 * place, and a decision keeps Got it there too. The rest waits in ⋯.
 */
export function inboxActionsOf(
  state: InboxCardState,
  can: Readonly<Record<InboxAction, boolean>>,
  phone = false,
): InboxActions {
  const offered = orderOf(state).filter((action) => can[action]);
  const primary =
    phone && state.archived && can.reply ? 'reply' : (offered[0] ?? null);
  const rest = offered.filter((action) => action !== primary);
  if (can['go-to-thread']) {
    rest.push('go-to-thread');
  }
  if (!phone) {
    return { primary, row: rest, more: [] };
  }
  const inRow =
    primary === 'reply' && rest.includes('archive')
      ? ARCHIVE_IN_PHONE_ROW
      : IN_PHONE_ROW;
  const staysInRow = (action: InboxAction): boolean =>
    inRow.has(action) || (action === 'dismiss' && state.kind === 'decision');
  return {
    primary,
    row: rest.filter(staysInRow),
    more: rest.filter((action) => !staysInRow(action)),
  };
}
