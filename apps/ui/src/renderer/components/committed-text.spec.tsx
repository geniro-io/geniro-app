// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type PendingTexts,
  useCommittedText,
  usePendingTexts,
} from './committed-text';
import { LiveTextarea } from './live-text-fields';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
const commit = vi.fn<(text: string) => void>();
const paused = vi.fn();
let owner: { commitNow: () => void } | null = null;

function Field({
  value,
  pending,
}: {
  value: string;
  pending: PendingTexts;
}): React.JSX.Element {
  const { text, typed } = useCommittedText(value, commit, {
    pauseMs: 500,
    pending,
  });
  return <LiveTextarea id="field" text={text} onChange={typed} />;
}

const otherCommit = vi.fn<(text: string) => void>();

function Other({ pending }: { pending: PendingTexts }): React.JSX.Element {
  const { text, typed } = useCommittedText('', otherCommit, {
    pauseMs: 500,
    pending,
  });
  return <LiveTextarea id="other" text={text} onChange={typed} />;
}

function Owner({ value }: { value: string }): React.JSX.Element {
  const pending = usePendingTexts(paused, 500);
  owner = pending;
  return (
    <>
      <Field value={value} pending={pending} />
      <Other pending={pending} />
    </>
  );
}

function render(value: string): void {
  act(() => {
    root.render(<Owner value={value} />);
  });
}

const field = (): HTMLTextAreaElement =>
  container.querySelector<HTMLTextAreaElement>('#field')!;

function typeText(text: string, into: HTMLTextAreaElement = field()): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(into, text);
    into.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useCommittedText', () => {
  it('commits once the user pauses, and tells the owner', () => {
    render('a');
    typeText('ab');
    typeText('abc');
    expect(commit).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(commit).toHaveBeenCalledExactlyOnceWith('abc');
    expect(paused).toHaveBeenCalledOnce();
  });

  it('waits for a pause across the document: typing on in another field holds both commits', () => {
    render('a');
    typeText('ab');
    act(() => {
      vi.advanceTimersByTime(400);
    });
    typeText('x', container.querySelector<HTMLTextAreaElement>('#other')!);
    act(() => {
      vi.advanceTimersByTime(400);
    });

    expect(commit).not.toHaveBeenCalled();
    expect(otherCommit).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(commit).toHaveBeenCalledExactlyOnceWith('ab');
    expect(otherCommit).toHaveBeenCalledExactlyOnceWith('x');
    expect(paused).toHaveBeenCalledOnce();
  });

  it('commits at the owner’s ask, before the pause', () => {
    render('a');
    typeText('ab');

    owner!.commitNow();

    expect(commit).toHaveBeenCalledExactlyOnceWith('ab');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(commit).toHaveBeenCalledOnce();
  });

  it('takes a value that changed elsewhere over what was typed, and commits nothing for it', () => {
    render('a');
    typeText('ab');

    render('z');
    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(field().value).toBe('z');
    expect(commit).not.toHaveBeenCalled();
  });

  it('keeps what was typed when the owner draws back its own commit', () => {
    render('a');
    typeText('ab');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    typeText('abc');

    render('ab');

    expect(field().value).toBe('abc');
  });
});
