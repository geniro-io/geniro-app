import {
  dropTabRecord,
  ownRecordKey,
  tabRecordsOnDevice,
} from '../tab-records';

export const KEPT_PRESS_PREFIX = 'geniro.waitingPress:';

/** What a button press sends again; it never carries the card's `changes`. */
export type KeptRequest =
  | { kind: 'action'; seq: number }
  | {
      kind: 'card';
      surfaceId: string;
      sourceComponentId: string;
      userMessage: string | null;
      context: Record<string, unknown>;
    };

/** `out`: a request is unanswered; `waiting`: the thread answered busy; `lost`: the answer never came. */
export type KeptState = 'out' | 'waiting' | 'lost';

export interface KeptPress {
  runId: string;
  group: string;
  id: string;
  isTeam: boolean;
  doneForMs?: number;
  clientMessageId: string;
  state: KeptState;
  /** The thread refused it as busy at least once, so it goes again only when the turn ends. */
  busy?: boolean;
  /** Null where a hidden field was part of the card: none of its values is written. */
  request: KeptRequest | null;
}

type ButtonAt = Pick<KeptPress, 'runId' | 'group' | 'id'>;

export interface KeptRecord {
  key: string;
  own: boolean;
  press: KeptPress;
}

const nameOf = ({ runId, group, id }: ButtonAt): string =>
  `${runId}|${group}|${id}`;

function readPress(raw: string | null): KeptPress | null {
  try {
    const press = JSON.parse(raw ?? 'null') as Partial<KeptPress> | null;
    return typeof press?.runId === 'string' &&
      typeof press.group === 'string' &&
      typeof press.id === 'string' &&
      typeof press.clientMessageId === 'string' &&
      typeof press.state === 'string' &&
      press.request !== undefined
      ? (press as KeptPress)
      : null;
  } catch {
    return null;
  }
}

export function keepPress(press: KeptPress): void {
  try {
    localStorage.setItem(
      ownRecordKey(KEPT_PRESS_PREFIX, nameOf(press)),
      JSON.stringify(press),
    );
  } catch {
    return;
  }
}

/** Every tab's presses, this tab's own first. */
export function keptPresses(): KeptRecord[] {
  return tabRecordsOnDevice(KEPT_PRESS_PREFIX)
    .flatMap(({ key, own, raw }) => {
      const press = readPress(raw);
      return press === null ? [] : [{ key, own, press }];
    })
    .sort((a, b) => Number(b.own) - Number(a.own));
}

/** Drops every tab's record of this button, or of the one press on it where named. */
export function forgetKeptPress(at: ButtonAt, clientMessageId?: string): void {
  for (const { key, raw } of tabRecordsOnDevice(
    KEPT_PRESS_PREFIX,
    nameOf(at),
  )) {
    if (
      clientMessageId === undefined ||
      readPress(raw)?.clientMessageId === clientMessageId
    ) {
      dropTabRecord(key);
    }
  }
}

export function forgetKeptPressesOf(runId: string): void {
  for (const { key, runId: name } of tabRecordsOnDevice(KEPT_PRESS_PREFIX)) {
    if (name.startsWith(`${runId}|`)) {
      dropTabRecord(key);
    }
  }
}

/** The id of a press whose answer was lost, so pressing the same thing again sends no second message. */
export function lostPressId(
  at: ButtonAt,
  request: KeptRequest | null,
): string | null {
  if (request === null) {
    return null;
  }
  const asked = JSON.stringify(request);
  const lost = tabRecordsOnDevice(KEPT_PRESS_PREFIX, nameOf(at))
    .map(({ raw }) => readPress(raw))
    .find(
      (press) =>
        press?.state === 'lost' && JSON.stringify(press.request) === asked,
    );
  return lost?.clientMessageId ?? null;
}
