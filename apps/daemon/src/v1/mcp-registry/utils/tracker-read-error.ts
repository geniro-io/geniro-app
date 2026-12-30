import { ProtocolError } from '@modelcontextprotocol/client';

import {
  authRefusal,
  RateLimitedError,
  RequestRefusedError,
} from './connection-problem';
import { rateLimitOf } from './rate-limit';

export const TRACKER_READ_CODES = [
  'TRACKER_NOT_READY',
  'TRACKER_TOOLS_CHANGED',
  'TRACKER_REFUSED',
  'TRACKER_BUSY',
  'TRACKER_NO_ANSWER',
  'TRACKER_NO_SITE',
] as const;
export type TrackerReadCode = (typeof TRACKER_READ_CODES)[number];

/** Why a tracker could not be read. It never carries the tracker's own words: they may quote an issue. */
export class TrackerReadError extends Error {
  override readonly name = 'TrackerReadError';

  constructor(readonly code: TrackerReadCode) {
    super(code);
  }
}

const MISSING = /\b404\b|does not exist/i;

/** An error a tracker's tool answered with; its words are judged here and go no further. */
export class TrackerToolError extends TrackerReadError {
  /** The tracker says there is no such issue, or this sign-in cannot see it. */
  readonly missing: boolean;

  constructor(text: string) {
    super(toolErrorCode(text));
    this.missing = MISSING.test(text);
  }
}

/** A failed request to a tracker, as the one code its reader is told. */
export function trackerReadErrorOf(error: unknown): TrackerReadError {
  if (error instanceof TrackerReadError) {
    return error;
  }
  if (error instanceof RateLimitedError) {
    return new TrackerReadError('TRACKER_BUSY');
  }
  if (authRefusal(error) !== null || error instanceof RequestRefusedError) {
    return new TrackerReadError('TRACKER_REFUSED');
  }
  return new TrackerReadError(
    error instanceof ProtocolError
      ? 'TRACKER_TOOLS_CHANGED'
      : 'TRACKER_NO_ANSWER',
  );
}

const BAD_ARGUMENTS =
  /-32602|input validation|invalid (?:arguments?|input|params?|parameters?)\b|unknown (?:fields?|arguments?)\b/i;
const NOT_ALLOWED =
  /\b(?:401|403)\b|unauthori[sz]ed|forbidden|not installed|permission|not authenticated/i;

function toolErrorCode(text: string): TrackerReadCode {
  if (rateLimitOf(text) !== null) {
    return 'TRACKER_BUSY';
  }
  if (BAD_ARGUMENTS.test(text)) {
    return 'TRACKER_TOOLS_CHANGED';
  }
  return NOT_ALLOWED.test(text) ? 'TRACKER_REFUSED' : 'TRACKER_NO_ANSWER';
}
