/** `unsent`: a Reply that did not go out, on a thread nothing else lists. */
export type InboxCardKind = 'decision' | 'finished' | 'failed' | 'unsent';

export type InboxAction =
  'reply' | 'archive' | 'unarchive' | 'retry' | 'go-to-thread' | 'dismiss';

export interface InboxCardState {
  kind: InboxCardKind;
  archived: boolean;
}

export interface InboxActions {
  primary: InboxAction | null;
  row: InboxAction[];
  apart: InboxAction | null;
  /** Kept behind the row's ⋯ menu. */
  more: InboxAction[];
}

const MORE_ON_PHONE: InboxAction[] = [
  'retry',
  'unarchive',
  'dismiss',
  'archive',
];

type Layout = Omit<InboxActions, 'more'>;

function layoutOf(state: InboxCardState, canRetry: boolean): Layout {
  if (state.archived) {
    return {
      primary: 'unarchive',
      row: ['reply', 'go-to-thread'],
      apart: 'dismiss',
    };
  }
  if (state.kind === 'unsent') {
    return { primary: 'reply', row: ['go-to-thread'], apart: 'dismiss' };
  }
  if (state.kind === 'decision') {
    return {
      primary: 'reply',
      row: ['archive', 'go-to-thread'],
      apart: 'dismiss',
    };
  }
  if (state.kind === 'finished') {
    return {
      primary: 'archive',
      row: ['reply', 'go-to-thread'],
      apart: 'dismiss',
    };
  }
  if (canRetry) {
    return {
      primary: 'retry',
      row: ['reply', 'archive', 'go-to-thread'],
      apart: 'dismiss',
    };
  }
  return {
    primary: 'reply',
    row: ['archive', 'go-to-thread'],
    apart: 'dismiss',
  };
}

function offered(
  state: InboxCardState,
  can: Readonly<Record<InboxAction, boolean>>,
): Layout {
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

/**
 * On a phone the row holds the way into the thread alone: Reply is the main
 * press wherever it is offered, and every other press waits behind ⋯.
 */
function phoneLayoutOf(wide: Layout): InboxActions {
  const all = [wide.primary, ...wide.row, wide.apart].filter(
    (action): action is InboxAction => action !== null,
  );
  const primary = all.includes('reply') ? 'reply' : wide.primary;
  return {
    primary,
    row:
      primary !== 'go-to-thread' && all.includes('go-to-thread')
        ? ['go-to-thread']
        : [],
    apart: null,
    more: MORE_ON_PHONE.filter(
      (action) => action !== primary && all.includes(action),
    ),
  };
}

export function inboxActionsOf(
  state: InboxCardState,
  can: Readonly<Record<InboxAction, boolean>>,
  phone = false,
): InboxActions {
  const wide = offered(state, can);
  return phone ? phoneLayoutOf(wide) : { ...wide, more: [] };
}
