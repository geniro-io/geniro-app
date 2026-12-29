/** `unsent`: a Reply that did not go out, on a thread nothing else lists. */
export type InboxCardKind = 'decision' | 'finished' | 'failed' | 'unsent';

export type InboxAction =
  'reply' | 'archive' | 'unarchive' | 'retry' | 'go-to-thread' | 'dismiss';

export interface InboxCardState {
  kind: InboxCardKind;
  archived: boolean;
}

/** One row: the main press, the rest in order, the way into the chat last. */
export interface InboxActions {
  primary: InboxAction | null;
  row: InboxAction[];
  /** Kept behind the row's ⋯ menu. */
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
    case 'finished':
      return ['reply', 'archive', 'dismiss'];
  }
}

const IN_PHONE_ROW: ReadonlySet<InboxAction> = new Set(['reply']);

/**
 * What a card about a chat offers. Archive puts the chat away and Hide
 * (`dismiss`) only the card, so they are never one press. On a phone the row
 * keeps the main press, Reply and the way into the chat; the rest waits in ⋯.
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
  const inRow = phone
    ? rest.filter((action) => IN_PHONE_ROW.has(action))
    : rest;
  return {
    primary,
    row: can['go-to-thread'] ? [...inRow, 'go-to-thread'] : inRow,
    more: rest.filter((action) => !inRow.includes(action)),
  };
}
