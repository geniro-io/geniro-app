import type { RowOrigin } from '../chat.types';

/** The origin a tool's call context names, or none for a call made outside a script. */
export function rowOriginOf(context: {
  scriptCallId?: string;
}): RowOrigin | undefined {
  return context.scriptCallId === undefined
    ? undefined
    : { scriptCallId: context.scriptCallId };
}

/** What a row's payload carries for its origin: nothing, or `scriptCallId`. */
export function originFields(origin: RowOrigin | undefined): {
  scriptCallId?: string;
} {
  return origin === undefined ? {} : { scriptCallId: origin.scriptCallId };
}
