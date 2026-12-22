// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as chipModule from '../components/ui/chip';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient, DebugLogEntry } from '../daemon-client';
import { DebugPanel } from './debug-panel';

const renders = vi.hoisted(() => ({ chip: 0 }));

vi.mock('../components/ui/chip', async (importOriginal) => {
  const actual = await importOriginal<typeof chipModule>();
  return {
    ...actual,
    Chip: (props: Parameters<typeof actual.Chip>[0]) => {
      renders.chip += 1;
      return actual.Chip(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function entry(seq: number, over: Partial<DebugLogEntry> = {}): DebugLogEntry {
  return {
    seq,
    at: `2026-08-07T12:00:0${seq}.000Z`,
    channel: 'daemon',
    level: 'info',
    message: `line ${seq}`,
    context: null,
    ...over,
  };
}

function makeApis(
  page: Partial<{
    entries: DebugLogEntry[];
    channels: string[];
    filePath: string | null;
    dropped: number;
    lastSeq: number;
  }> = {},
): {
  apis: DaemonApis;
  readDebugLog: ReturnType<typeof vi.fn>;
  setDebugChannels: ReturnType<typeof vi.fn>;
} {
  const readDebugLog = vi.fn().mockResolvedValue({
    entries: page.entries ?? [],
    channels: page.channels ?? ['daemon', 'transcript', 'ui'],
    filePath: page.filePath ?? '/tmp/logs/geniro-daemon-1.jsonl',
    dropped: page.dropped ?? 0,
    lastSeq: page.lastSeq ?? 0,
  });
  const setDebugChannels = vi
    .fn()
    .mockImplementation(
      ({ debugSettingsDto }: { debugSettingsDto: { channels: string[] } }) =>
        Promise.resolve({ channels: debugSettingsDto.channels }),
    );
  return {
    readDebugLog,
    setDebugChannels,
    apis: {
      diagnostics: {
        readDebugLog,
        setDebugChannels,
        buildDiagnosticsReport: vi.fn(),
        recordUiLog: vi.fn(),
      },
    } as unknown as DaemonApis,
  };
}

function makeClient(): {
  client: DaemonClient;
  emit: (entry: DebugLogEntry) => void;
  setDebugStream: ReturnType<typeof vi.fn>;
} {
  let listener: ((entry: DebugLogEntry) => void) | null = null;
  const setDebugStream = vi.fn();
  return {
    setDebugStream,
    emit: (value) => listener?.(value),
    client: {
      setDebugStream,
      onDebugEntry: (fn: (entry: DebugLogEntry) => void) => {
        listener = fn;
        return () => {
          listener = null;
        };
      },
    } as unknown as DaemonClient,
  };
}

async function mount(apis: DaemonApis, client: DaemonClient): Promise<void> {
  await act(async () => {
    root.render(<DebugPanel apis={apis} client={client} onClose={vi.fn()} />);
  });
}

beforeEach(() => {
  // jsdom implements no element scrolling; the panel's tail-follow calls
  // `scrollTo` on its own scroll box (see `scroll-to-bottom.ts`).
  Element.prototype.scrollTo = vi.fn();
  (
    window as unknown as {
      geniro: { revealPath: unknown; toggleDevTools: unknown };
    }
  ).geniro = {
    revealPath: vi.fn().mockResolvedValue({ revealed: true, reason: null }),
    toggleDevTools: vi.fn().mockResolvedValue(undefined),
  };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('DebugPanel', () => {
  it('backfills over REST and then streams live entries', async () => {
    // Both halves matter: a panel opened mid-incident must show what led up to
    // it, not only what happens after someone thought to look.
    const { apis, readDebugLog } = makeApis({
      entries: [entry(1)],
      lastSeq: 1,
    });
    const { client, emit } = makeClient();
    await mount(apis, client);

    expect(readDebugLog).toHaveBeenCalled();
    expect(container.textContent).toContain('line 1');

    await act(async () => emit(entry(2, { message: 'live line' })));
    expect(container.textContent).toContain('live line');
  });

  it('asks the daemon to start streaming, and to stop on unmount', async () => {
    // The daemon only sends the debug room to sockets that asked. Failing to
    // unsubscribe would keep every agent-stdio line flowing to a panel nobody
    // is looking at, for the rest of the session.
    const { apis } = makeApis();
    const { client, setDebugStream } = makeClient();
    await mount(apis, client);

    expect(setDebugStream).toHaveBeenCalledWith(true);

    await act(async () => root.unmount());
    expect(setDebugStream).toHaveBeenLastCalledWith(false);
  });

  it('holds the list still while paused, and does not buffer', async () => {
    // Pausing is what someone does to READ. Buffering would dump the backlog
    // the instant they resume — deferring the movement rather than stopping it.
    const { apis } = makeApis();
    const { client, emit } = makeClient();
    await mount(apis, client);

    const pause = [...container.querySelectorAll('button')].find((b) =>
      b.getAttribute('aria-label')?.includes('Pause'),
    )!;
    await act(async () => pause.click());
    await act(async () => emit(entry(9, { message: 'while-paused' })));

    expect(container.textContent).not.toContain('while-paused');
  });

  it('filters on the message, the channel and the context', async () => {
    const { apis } = makeApis({
      entries: [
        entry(1, { message: 'keep me' }),
        entry(2, { message: 'other', channel: 'transcript' }),
        entry(3, { message: 'third', context: { runId: 'abc123' } }),
      ],
      lastSeq: 3,
    });
    const { client } = makeClient();
    await mount(apis, client);

    const filter = container.querySelector('input')!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      setValue.call(filter, 'abc123');
      filter.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(container.textContent).toContain('third');
    expect(container.textContent).not.toContain('keep me');
  });

});

