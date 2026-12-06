import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * A value held outside React state, for one that changes far more often than
 * the screen around its readers should redraw: each reader subscribes to it
 * (or to one fact read off it) instead of receiving it as a prop.
 */
export interface LiveValue<T> {
  get: () => T;
  /** A value or an updater, as `setState` takes one; applied at once. */
  set: (next: T | ((current: T) => T)) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createLiveValue<T>(initial: T): LiveValue<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      const resolved =
        typeof next === 'function' ? (next as (current: T) => T)(value) : next;
      if (Object.is(resolved, value)) {
        return;
      }
      value = resolved;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** A store this component owns for its life, seeded once from `initial`. */
export function useOwnLiveValue<T>(initial: T | (() => T)): LiveValue<T> {
  const [store] = useState(() =>
    createLiveValue(
      typeof initial === 'function' ? (initial as () => T)() : initial,
    ),
  );
  return store;
}

/**
 * One field of a store's value, as a store of its own: its readers redraw when
 * that field changes, never when a sibling field does.
 */
export function liveField<T extends object, K extends keyof T>(
  store: LiveValue<T>,
  key: K,
): LiveValue<T[K]> {
  return {
    get: () => store.get()[key],
    set: (next) =>
      store.set((current) => ({
        ...current,
        [key]:
          typeof next === 'function'
            ? (next as (value: T[K]) => T[K])(current[key])
            : next,
      })),
    subscribe: store.subscribe,
  };
}

/** The whole value, for the one reader that draws it. */
export function useLiveValue<T>(store: LiveValue<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

/**
 * One fact read off the value: the caller redraws only when it changes, so
 * `read` must answer a primitive (or a value it keeps stable).
 */
export function useLiveValueFact<T, F>(
  store: LiveValue<T>,
  read: (value: T) => F,
): F {
  return useSyncExternalStore(store.subscribe, () => read(store.get()));
}

/**
 * A text store's value as it stood once it stopped changing for `delayMs`: the
 * caller redraws once per pause, not once per key. An emptied text settles at
 * once, so clearing a search shows everything without a wait.
 */
export function useSettledLiveValue(
  store: LiveValue<string>,
  delayMs: number,
): string {
  const [settled, setSettled] = useState(() => store.get());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const off = store.subscribe(() => {
      stop();
      if (store.get() === '') {
        setSettled('');
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        setSettled(store.get());
      }, delayMs);
    });
    return () => {
      off();
      stop();
    };
  }, [store, delayMs]);
  return settled;
}
