// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import {
  PAIR_KEY,
  readStoredPair,
  readStoredShare,
  SHARE_KEY,
  type StoredPair,
  storePair,
  storeShare,
} from './split-store';

const PAIR: StoredPair = {
  left: { kind: 'chat', runId: 'a' },
  right: { kind: 'manager' },
  active: 'right',
  details: true,
  browser: false,
};

const stored = (over: Record<string, unknown>): string =>
  JSON.stringify({ ...PAIR, ...over });

describe('the pair this device left open', () => {
  afterEach(() => localStorage.clear());

  it('comes back as it was, and not at all once one chat is left', () => {
    storePair(PAIR);
    expect(readStoredPair()).toEqual(PAIR);
    storePair(null);
    expect(readStoredPair()).toBeNull();
  });

  it.each([
    ['text that is no record', '{"left":'],
    ['nothing in it', 'null'],
    ['a half that names no chat', stored({ right: { kind: 'chat' } })],
    ['a half of an unknown kind', stored({ left: { kind: 'diff' } })],
    ['the same chat twice', stored({ right: PAIR.left })],
    ['no active half', stored({ active: 'both' })],
  ])('is no pair with %s', (_, raw) => {
    localStorage.setItem(PAIR_KEY, raw);
    expect(readStoredPair()).toBeNull();
  });

  it('leaves the share of the halves behind, even again when it is out of range', () => {
    storePair(PAIR);
    storeShare(0.6);
    storePair(null);
    expect(readStoredShare()).toBe(0.6);
    localStorage.setItem(SHARE_KEY, '7');
    expect(readStoredShare()).toBe(0.5);
  });
});
