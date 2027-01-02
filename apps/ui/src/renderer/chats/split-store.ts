import { dropFromDevice, keepOnDevice, keptOnDevice } from '../device-storage';

/** What one half holds. */
export type HalfContent =
  { kind: 'chat'; runId: string } | { kind: 'manager' } | { kind: 'new' };

export interface StoredPair {
  left: HalfContent;
  right: HalfContent;
  active: 'left' | 'right';
  /** Whether Details and the browser stand beside the pair. */
  details: boolean;
  browser: boolean;
}

export const PAIR_KEY = 'geniro:chats-pair';

/** The share of the left half, kept apart from the pair: the next pair opens at it. */
export const SHARE_KEY = 'geniro:chats-pair-share';

export const EVEN_SHARE = 0.5;

export function readStoredShare(): number {
  const share = Number(keptOnDevice(SHARE_KEY));
  return share > 0 && share < 1 ? share : EVEN_SHARE;
}

export function storeShare(share: number): void {
  keepOnDevice(SHARE_KEY, String(share));
}

export function sameContent(a: HalfContent, b: HalfContent): boolean {
  return a.kind === 'chat'
    ? b.kind === 'chat' && a.runId === b.runId
    : a.kind === b.kind;
}

function contentOf(value: unknown): HalfContent | null {
  const { kind, runId } = (value ?? {}) as Record<string, unknown>;
  if (kind === 'manager' || kind === 'new') {
    return { kind };
  }
  return kind === 'chat' && typeof runId === 'string' && runId !== ''
    ? { kind, runId }
    : null;
}

/** The pair this device left open, or null: a record that cannot be read is no pair. */
export function readStoredPair(): StoredPair | null {
  const raw = keptOnDevice(PAIR_KEY);
  if (raw === null) {
    return null;
  }
  try {
    const value = (JSON.parse(raw) ?? {}) as Record<string, unknown>;
    const left = contentOf(value.left);
    const right = contentOf(value.right);
    const { active } = value;
    if (
      left === null ||
      right === null ||
      sameContent(left, right) ||
      (active !== 'left' && active !== 'right')
    ) {
      return null;
    }
    return {
      left,
      right,
      active,
      details: value.details === true,
      browser: value.browser === true,
    };
  } catch {
    return null;
  }
}

export function storePair(pair: StoredPair | null): void {
  if (pair === null) {
    dropFromDevice(PAIR_KEY);
  } else {
    keepOnDevice(PAIR_KEY, JSON.stringify(pair));
  }
}
