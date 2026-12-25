// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type SettingsSaveFacts,
  type SettingsSaveState,
  useSettingsSaveState,
} from './settings-save';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({
  onRender,
}: {
  onRender: (state: SettingsSaveState) => void;
}): null {
  onRender(useSettingsSaveState());
  return null;
}

function deferred(): {
  promise: Promise<unknown>;
  resolve: () => void;
  reject: (err: Error) => void;
} {
  let resolve: () => void = () => undefined;
  let reject: (err: Error) => void = () => undefined;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = () => res(undefined);
    reject = rej;
  });
  return { promise, resolve, reject };
}

let container: HTMLDivElement;
let root: Root;
let latest: SettingsSaveState | null = null;

function facts(): SettingsSaveFacts {
  return state().facts.get();
}

function state(): SettingsSaveState {
  if (latest === null) {
    throw new Error('the harness has not rendered');
  }
  return latest;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function track(
  write: () => Promise<unknown>,
  again?: () => void,
): Promise<void> {
  await act(async () => {
    await state()
      .save.track(['theme'], write, again)
      .catch(() => undefined);
  });
}

beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  latest = null;
  await act(async () => {
    root.render(
      <Harness
        onRender={(next) => {
          latest = next;
        }}
      />,
    );
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('useSettingsSaveState — Retry', () => {
  it("shows the error, and Retry runs the caller's own action when one is given", async () => {
    const write = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('disk full'));
    const again = vi.fn();

    await track(write, again);
    expect(facts().kind).toBe('error');
    expect(facts().message).toBe('disk full');

    await act(async () => {
      facts().retry?.();
    });
    expect(again).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('runs the write itself on Retry when no action is given, and says saved once it lands', async () => {
    const write = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValue(undefined);

    await track(write);
    expect(facts().kind).toBe('error');

    await act(async () => {
      facts().retry?.();
    });
    await settle();

    expect(write).toHaveBeenCalledTimes(2);
    expect(facts().kind).toBe('saved');
    expect(facts().retry).toBeNull();
  });
});

describe('useSettingsSaveState — two settings', () => {
  it('keeps Not saved and its Retry when another setting saves after the refusal', async () => {
    const again = vi.fn();
    await track(() => Promise.reject(new Error('no answer')), again);
    await act(async () => {
      await state().save.track(['collapseToolSteps'], () => Promise.resolve());
    });

    expect(facts().kind).toBe('error');
    facts().retry?.();
    expect(again).toHaveBeenCalledOnce();
  });
});

describe('useSettingsSaveState — why a write failed', () => {
  it('names a read-only settings file when the write was refused for permission', async () => {
    await track(() =>
      Promise.reject(
        new Error(
          "Error invoking remote method 'geniro:updateSettings': Error: EACCES: permission denied, open '/x/settings.json.tmp'",
        ),
      ),
    );
    expect(facts().kind).toBe('error');
    expect(facts().reason).toBe('the settings file is read-only');
  });
});

describe('useSettingsSaveState — the latest write decides', () => {
  it('leaves Saved and no Retry when an older write fails after a newer one succeeded', async () => {
    const older = deferred();
    const newer = deferred();

    let olderDone: Promise<void> = Promise.resolve();
    await act(async () => {
      olderDone = state()
        .save.track(['theme'], () => older.promise)
        .catch(() => undefined);
      const newerDone = state()
        .save.track(['theme'], () => newer.promise)
        .catch(() => undefined);
      newer.resolve();
      await newerDone;
    });
    expect(facts().kind).toBe('saved');

    await act(async () => {
      older.reject(new Error('late refusal'));
      await olderDone;
    });

    expect(facts().kind).toBe('saved');
    expect(facts().retry).toBeNull();
  });

  it('shows Not saved when a newer write fails after an older one succeeded', async () => {
    await track(() => Promise.resolve(undefined));
    expect(facts().kind).toBe('saved');

    await track(() => Promise.reject(new Error('disk full')));

    expect(facts().kind).toBe('error');
    expect(facts().retry).not.toBeNull();
  });
});
