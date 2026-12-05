export type InboxCardKind = 'decision' | 'finished' | 'failed';

export type InboxAction =
  | 'reply'
  | 'archive'
  | 'unarchive'
  | 'retry'
  | 'open-chat'
  | 'new-popup'
  | 'go-to-thread'
  | 'dismiss';

export interface InboxCardState {
  kind: InboxCardKind;
  archived: boolean;
  reopened: boolean;
}

export interface InboxActions {
  primary: InboxAction | null;
  row: InboxAction[];
  apart: InboxAction | null;
}

interface ActionLayout {
  primary: InboxAction | null;
  row: InboxAction[];
  apart: InboxAction | null;
}

const OPENERS: InboxAction[] = ['open-chat', 'new-popup', 'go-to-thread'];

function layoutOf(state: InboxCardState, canRetry: boolean): ActionLayout {
  if (state.reopened) {
    return { primary: 'reply', row: [...OPENERS], apart: null };
  }
  if (state.archived) {
    return {
      primary: 'unarchive',
      row: ['reply', ...OPENERS],
      apart: state.kind === 'failed' ? null : 'dismiss',
    };
  }
  if (state.kind === 'decision') {
    return { primary: 'reply', row: ['archive', ...OPENERS], apart: 'dismiss' };
  }
  if (state.kind === 'finished') {
    return { primary: 'archive', row: ['reply', ...OPENERS], apart: 'dismiss' };
  }
  if (canRetry) {
    return { primary: 'retry', row: ['reply', ...OPENERS], apart: 'archive' };
  }
  return { primary: 'reply', row: ['archive', ...OPENERS], apart: null };
}

export function inboxActionsOf(
  state: InboxCardState,
  can: Readonly<Record<InboxAction, boolean>>,
): InboxActions {
  const layout = layoutOf(state, can.retry);
  const row = layout.row.filter((action) => can[action]);
  const apart =
    layout.apart !== null && can[layout.apart] ? layout.apart : null;
  const primary =
    layout.primary !== null && can[layout.primary] ? layout.primary : null;
  if (primary !== null) {
    return { primary, row, apart };
  }
  const [promoted, ...rest] = row;
  if (promoted === undefined) {
    return { primary: null, row, apart };
  }
  return { primary: promoted, row: rest, apart };
}
