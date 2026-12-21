// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { DataState, LoadFailed } from './load-state';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(
  props: Partial<React.ComponentProps<typeof DataState<string[]>>>,
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <DataState<string[]>
        data={null}
        what="your tasks"
        loading="Loading your tasks…"
        empty="No tasks yet."
        {...props}>
        {(rows) => (
          <ul>
            {rows.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
        )}
      </DataState>,
    );
  });
  return container;
}

describe('LoadFailed Retry on a phone', () => {
  it.each(['block', 'inline'] as const)(
    'stretches its press target to 40px by the shared box in the %s layout and keeps the button’s own size',
    (layout) => {
      ({ root, container } = openRoot());
      act(() => {
        root!.render(
          <LoadFailed what="your tasks" layout={layout} onRetry={vi.fn()} />,
        );
      });
      const retry = container.querySelector('button')!;

      expect(retry.className.split(' ')).toEqual(
        expect.arrayContaining(PHONE_TOUCH_REACH_CLASS.split(' ')),
      );
      expect(retry.className).not.toContain('max-sm:h-touch');
    },
  );
});

describe('LoadFailed — focus after a successful Retry', () => {
  function Pane({ loaded }: { loaded: boolean }): React.JSX.Element {
    return (
      <DataState<string[]>
        data={loaded ? ['a'] : null}
        error={loaded ? null : 'timeout'}
        what="your tasks"
        loading="Loading your tasks…"
        onRetry={() => undefined}>
        {(rows) => <p>{rows.join()}</p>}
      </DataState>
    );
  }

  function Shell({
    loaded,
    inDialog = false,
  }: {
    loaded: boolean;
    inDialog?: boolean;
  }): React.JSX.Element {
    return (
      <>
        <main data-focus-home>
          {inDialog ? null : <Pane loaded={loaded} />}
        </main>
        {inDialog ? (
          <div role="dialog" aria-modal="true">
            <div data-slot="card" tabIndex={-1}>
              <Pane loaded={loaded} />
            </div>
          </div>
        ) : null}
      </>
    );
  }

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  it('hands focus to the app’s content when the pressed Retry leaves with the failure', async () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Shell loaded={false} />);
    });
    const retry = container.querySelector('button')!;
    retry.focus();
    expect(document.activeElement).toBe(retry);

    act(() => {
      root!.render(<Shell loaded />);
    });
    await settle();

    expect(container.querySelector('button')).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('main'));
  });

  it('hands focus to the card of the dialog the failure stood in, never to the page behind it', async () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Shell loaded={false} inDialog />);
    });
    container.querySelector('button')!.focus();

    act(() => {
      root!.render(<Shell loaded inDialog />);
    });
    await settle();

    expect(document.activeElement).toBe(
      container.querySelector('[data-slot="card"]'),
    );
  });

  it('leaves focus where the user put it when it was not in the failure', async () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <>
          <input aria-label="Elsewhere" />
          <Shell loaded={false} />
        </>,
      );
    });
    const elsewhere = container.querySelector('input')!;
    elsewhere.focus();

    act(() => {
      root!.render(
        <>
          <input aria-label="Elsewhere" />
          <Shell loaded />
        </>,
      );
    });
    await settle();

    expect(document.activeElement).toBe(elsewhere);
  });

  it('hands focus on from the inline layout too', async () => {
    function Inline({ failed }: { failed: boolean }): React.JSX.Element {
      return (
        <main data-focus-home>
          {failed ? (
            <LoadFailed what="rows" layout="inline" onRetry={vi.fn()} />
          ) : (
            <p>rows</p>
          )}
        </main>
      );
    }
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Inline failed />);
    });
    container.querySelector('button')!.focus();

    act(() => {
      root!.render(<Inline failed={false} />);
    });
    await settle();

    expect(document.activeElement).toBe(container.querySelector('main'));
  });
});

describe('LoadFailed — focus after a Retry that fails again', () => {
  type Phase = 'failed' | 'loading' | 'loaded';

  function Pane({
    phase,
    what = 'your tasks',
  }: {
    phase: Phase;
    what?: string;
  }): React.JSX.Element {
    return (
      <DataState<string[]>
        data={phase === 'loaded' ? ['a'] : null}
        error={phase === 'failed' ? 'HTTP 503' : null}
        what={what}
        loading="Loading…"
        onRetry={() => undefined}>
        {(rows) => <p>{rows.join()}</p>}
      </DataState>
    );
  }

  function Shell({
    phase,
    inDialog = false,
    what,
  }: {
    phase: Phase;
    inDialog?: boolean;
    what?: string;
  }): React.JSX.Element {
    return (
      <>
        <input aria-label="Elsewhere" />
        <main data-focus-home>
          {inDialog ? null : <Pane phase={phase} {...(what ? { what } : {})} />}
        </main>
        {inDialog ? (
          <div role="dialog" aria-modal="true">
            <div data-slot="card" tabIndex={-1}>
              <Pane phase={phase} />
            </div>
          </div>
        ) : null}
      </>
    );
  }

  const show = (phase: Phase, inDialog = false, what?: string): void => {
    act(() => {
      root!.render(
        <Shell phase={phase} inDialog={inDialog} {...(what ? { what } : {})} />,
      );
    });
  };
  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };
  const retryButton = (): HTMLButtonElement =>
    container!.querySelector<HTMLButtonElement>(
      '[data-slot="load-failed"] button',
    )!;
  const pressRetry = (): void => {
    retryButton().focus();
    act(() => {
      retryButton().click();
    });
  };

  afterEach(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
  });

  it('gives focus back to the new Retry when the read fails again', async () => {
    ({ root, container } = openRoot());
    show('failed');
    pressRetry();
    show('loading');
    await settle();
    expect(document.activeElement).toBe(container.querySelector('main'));

    show('failed');

    expect(document.activeElement).toBe(retryButton());
  });

  it('does it each time the read keeps failing', async () => {
    ({ root, container } = openRoot());
    show('failed');
    for (let attempt = 0; attempt < 3; attempt++) {
      pressRetry();
      show('loading');
      await settle();
      show('failed');
      expect(document.activeElement).toBe(retryButton());
    }
  });

  it('gives it back inside a dialog as well, from the card the focus waited on', async () => {
    ({ root, container } = openRoot());
    show('failed', true);
    pressRetry();
    show('loading', true);
    await settle();
    expect(document.activeElement).toBe(
      container.querySelector('[data-slot="card"]'),
    );

    show('failed', true);

    expect(document.activeElement).toBe(retryButton());
  });

  it('leaves focus on the success it ends in', async () => {
    ({ root, container } = openRoot());
    show('failed');
    pressRetry();
    show('loading');
    await settle();

    show('loaded');
    await settle();

    expect(document.activeElement).toBe(container.querySelector('main'));
  });

  it('does not pull focus back from where the user went meanwhile', async () => {
    ({ root, container } = openRoot());
    show('failed');
    pressRetry();
    show('loading');
    await settle();
    const elsewhere = container.querySelector('input')!;
    elsewhere.focus();

    show('failed');

    expect(document.activeElement).toBe(elsewhere);
  });

  it('stops waiting once the user presses a key or the pointer', async () => {
    ({ root, container } = openRoot());
    show('failed');
    pressRetry();
    show('loading');
    await settle();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    });

    show('failed');

    expect(document.activeElement).toBe(container.querySelector('main'));
  });

  it('keeps waiting through the repeats of a key still held on Retry', async () => {
    ({ root, container } = openRoot());
    show('failed');
    pressRetry();
    show('loading');
    await settle();
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', repeat: true }),
      );
    });

    show('failed');

    expect(document.activeElement).toBe(retryButton());
  });

  it('waits on nothing when the press did not hold focus on Retry', async () => {
    ({ root, container } = openRoot());
    show('failed');
    act(() => {
      retryButton().click();
    });
    show('loading');
    await settle();

    show('failed');

    expect(document.activeElement).not.toBe(retryButton());
  });

  it('gives focus only to the Retry of the same read', async () => {
    ({ root, container } = openRoot());
    show('failed');
    pressRetry();
    show('loading');
    await settle();

    show('failed', false, 'your projects');

    expect(document.activeElement).not.toBe(retryButton());
  });
});

describe('DataState', () => {
  it('names what loads before the first answer, never the empty state', () => {
    const view = render({});
    const status = view.querySelector('[role="status"]');
    expect(status?.textContent).toBe('Loading your tasks…');
    expect(view.textContent).not.toContain('No tasks yet.');
  });

  it('shows the empty state only once the data came back empty', () => {
    const view = render({ data: [] });
    expect(view.querySelector('[role="status"]')).toBeNull();
    expect(view.textContent).toBe('No tasks yet.');
  });

  it('shows a failed first read as what did not load, with the daemon’s own reason under it and Retry', () => {
    const onRetry = vi.fn();
    const view = render({
      error:
        'daemon GET /v1/tasks failed (500): {"code":"BOOM","message":"The database is busy."}',
      onRetry,
    });
    const alert = view.querySelector('[role="alert"]')!;
    expect(
      alert.querySelector('[data-slot="load-failed-title"]')?.textContent,
    ).toBe('Couldn’t load your tasks.');
    expect(
      alert.querySelector('[data-slot="load-failed-detail"]')?.textContent,
    ).toBe('The database is busy.');
    expect(alert.textContent).not.toContain('daemon GET');
    expect(alert.textContent).not.toContain('{');
    expect(view.textContent).not.toContain('No tasks yet.');
    const retry = [...view.querySelectorAll('button')].find(
      (button) => button.textContent === 'Retry',
    );
    act(() => retry?.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps a long reason inside the pane rather than sizing to its longest word', () => {
    const view = render({ error: `No room for /${'folder'.repeat(40)}` });
    const detail = view.querySelector('[data-slot="load-failed-detail"]')!;
    expect([...detail.classList]).toEqual(
      expect.arrayContaining(['w-full', 'break-words']),
    );
  });

  it('says the status of an error the daemon gave no sentence for, never its method, path or body', () => {
    const view = render({
      error: 'daemon GET /v1/tasks failed (502): <html>Bad gateway</html>',
    });
    expect(
      view.querySelector('[data-slot="load-failed-detail"]')?.textContent,
    ).toBe('The daemon answered with an error (502).');
  });

  it('shows a plain-text body the daemon sent as it is', () => {
    const view = render({
      error: 'daemon GET /v1/tasks failed (503): the daemon is shutting down',
    });
    expect(
      view.querySelector('[data-slot="load-failed-detail"]')?.textContent,
    ).toBe('the daemon is shutting down');
  });

  it('says the daemon could not be reached when it did not answer', () => {
    const view = render({
      error: 'daemon GET /v1/tasks failed (no answer): Failed to fetch',
    });
    expect(
      view.querySelector('[data-slot="load-failed-detail"]')?.textContent,
    ).toBe('Could not reach the daemon — Failed to fetch');
  });

  it('keeps a reason that is already a sentence as it is', () => {
    const view = render({ error: 'The items could not be read.' });
    expect(
      view.querySelector('[data-slot="load-failed-detail"]')?.textContent,
    ).toBe('The items could not be read.');
  });

  it('keeps data on screen through a re-read that failed', () => {
    const view = render({ data: ['Ship it'], error: 'daemon GET failed' });
    expect(view.querySelector('li')?.textContent).toBe('Ship it');
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(view.querySelector('[role="status"]')).toBeNull();
  });

  it('draws a node loader as given, such as a skeleton', () => {
    const view = render({ loading: <div data-testid="skeleton" /> });
    expect(view.querySelector('[data-testid="skeleton"]')).not.toBeNull();
  });
});

describe('LoadFailed inline', () => {
  it('puts what did not load, the readable reason and Retry on one line', () => {
    ({ root, container } = openRoot());
    const onRetry = vi.fn();
    act(() => {
      root!.render(
        <LoadFailed
          layout="inline"
          what="this sub-agent’s steps"
          message='Error: daemon GET /v1/chats/r/calls/c failed (500): {"statusCode":500}'
          onRetry={onRetry}
        />,
      );
    });
    const alert = container.querySelector('[data-slot="load-failed"]')!;
    expect(alert.textContent).toBe(
      'Couldn’t load this sub-agent’s steps.The daemon answered with an error (500).Retry',
    );
    act(() => alert.querySelector('button')?.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
