// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestInfo, PullRequestState } from '../../shared/contracts';
import { BrowserPaneContext } from './browser/browser-pane-context';
import {
  PullRequestBadge,
  PullRequestListRow,
  ThreadPullRequestChip,
  ThreadPullRequestRow,
} from './pull-request-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function pr(
  state: PullRequestState = 'open',
  isDraft = false,
): PullRequestInfo {
  return {
    number: 70,
    title: 'builder polish',
    state,
    isDraft,
    headRefName: 'fix/builder',
    isCrossRepository: false,
    headRepositoryOwner: 'someone',
    author: 'someone',
    url: 'https://github.com/o/r/pull/70',
    updatedAt: '2026-08-01T00:00:00Z',
    added: null,
    removed: null,
    changedFiles: null,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(ui: ReactNode): Promise<void> {
  await act(async () => {
    root.render(ui);
  });
}

describe('a GitLab merge request', () => {
  const url = 'https://gitlab.com/group/web/-/merge_requests/42';
  const ref = {
    kind: 'gitlab' as const,
    host: 'gitlab.com',
    path: 'group/web',
    owner: 'group',
    repo: 'web',
    number: 42,
    url,
  };

  it('names an unresolved one by host, path and bang, and adds what is missing', async () => {
    await mount(
      <ThreadPullRequestChip
        result={{
          ref,
          pullRequest: null,
          access: {
            reason: 'cli-missing',
            cli: 'glab',
            host: 'gitlab.com',
            command: null,
          },
        }}
        showRepo={false}
      />,
    );
    expect(
      container
        .querySelector('[data-slot="pull-request-chip"]')
        ?.getAttribute('title'),
    ).toBe(
      'gitlab.com/group/web!42\nGitLab state is not shown: glab is not installed.',
    );
  });
});

describe('a pull request whose state could not be read', () => {
  const ref = {
    owner: 'o',
    repo: 'r',
    number: 70,
    url: 'https://github.com/o/r/pull/70',
  };

  it('keeps the last state read and says it was not refreshed', async () => {
    await mount(
      <ThreadPullRequestChip
        result={{ ref, pullRequest: pr('merged'), unread: 'failed' }}
        showRepo={false}
      />,
    );
    const chip = container.querySelector('[data-slot="pull-request-chip"]')!;
    expect(chip.getAttribute('title')).toContain('merged');
    expect(chip.getAttribute('title')).toContain(
      'Not refreshed — the host did not answer',
    );
    expect(chip.querySelector('.lucide-circle-dashed')).toBeNull();
  });

  const noAccess = {
    reason: 'no-access',
    cli: 'gh',
    host: 'github.com',
    path: 'o/r',
    command: null,
  } as const;

  it.each([
    [
      { unread: 'too-many' },
      'Status unavailable: only 24 repositories are read at once',
    ],
    [
      { unread: 'rate-limit' },
      'Status unavailable: the request limit is spent for now',
    ],
    [{ unread: 'failed' }, 'Status unavailable: the host did not answer'],
    [{ unread: 'not-found' }, 'Not found'],
    [{ access: noAccess }, 'No access to o/r on github.com.'],
  ] as const)(
    'says why in the row itself, where a touch reaches it: %o',
    async (why, text) => {
      const result = { ref, pullRequest: null, ...why };
      await mount(
        <>
          <PullRequestListRow result={result} showRepo={false} />
          <ThreadPullRequestRow result={result} showRepo={false} />
        </>,
      );
      expect(
        [
          ...container.querySelectorAll('[data-slot="pull-request-unread"]'),
        ].map((line) => line.textContent),
      ).toEqual([text, text]);
    },
  );

  it('leaves missing access to the note under the row', async () => {
    await mount(
      <PullRequestListRow
        result={{ ref, pullRequest: null, access: noAccess }}
        showRepo={false}
        accessNoted
      />,
    );
    expect(
      container.querySelector('[data-slot="pull-request-unread"]')?.textContent,
    ).toBe('Status unavailable');
  });

  it('carries the words for a touch screen when a known state was not refreshed', async () => {
    const result = { ref, pullRequest: pr('open'), unread: 'failed' } as const;
    await mount(
      <>
        <PullRequestListRow result={result} showRepo={false} />
        <ThreadPullRequestRow result={result} showRepo={false} />
        <PullRequestListRow
          result={{ ref, pullRequest: pr('open') }}
          showRepo={false}
        />
      </>,
    );
    expect(
      [...container.querySelectorAll('[data-slot="pull-request-stale"]')].map(
        (line) => line.textContent,
      ),
    ).toEqual([
      'Not refreshed — the host did not answer',
      'Not refreshed — the host did not answer',
    ]);
  });
});

describe('PullRequestBadge', () => {
  it('renders NO anchor — the sidebar row owns the click', async () => {
    // The row is itself an activatable element: an anchor nested in one is
    // invalid markup and steals the row's own click, so this is a correctness
    // pin rather than a styling preference. It is why this is a label and not
    // a chip, whose affordance would promise a press nothing here can honour.
    await mount(<PullRequestBadge pullRequest={pr()} />);

    expect(container.querySelector('a')).toBeNull();
  });
});

describe('ThreadPullRequestChip — recorded outcome', () => {
  const result = {
    ref: {
      owner: 'o',
      repo: 'r',
      number: 70,
      url: 'https://github.com/o/r/pull/70',
    },
    pullRequest: pr(),
  };

  it('draws no mark and no outcome line when none was recorded', async () => {
    await mount(<ThreadPullRequestChip result={result} showRepo={false} />);
    const chip = container.querySelector('[data-slot="pull-request-chip"]');
    expect(
      chip?.querySelector('[data-slot="pull-request-outcome"]'),
    ).toBeNull();
    expect(chip?.getAttribute('title')).not.toContain('Outcome');
  });
});

describe('pull request links — the chat browser', () => {
  const result = {
    ref: {
      owner: 'o',
      repo: 'r',
      number: 70,
      url: 'https://github.com/o/r/pull/70',
    },
    pullRequest: pr(),
  };

  function clickOn(element: Element | null): boolean {
    let notPrevented = true;
    act(() => {
      notPrevented =
        element?.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        ) ?? false;
    });
    return notPrevented;
  }

  it('opens the chip in the chat browser while its pane is open', async () => {
    const openUrl = vi.fn();
    await mount(
      <BrowserPaneContext.Provider
        value={{ openPane: vi.fn(), openUrl, isOpen: () => true }}>
        <ThreadPullRequestChip result={result} showRepo={false} />
      </BrowserPaneContext.Provider>,
    );

    expect(
      clickOn(container.querySelector('[data-slot="pull-request-chip"]')),
    ).toBe(false);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(
      'https://github.com/o/r/pull/70',
    );
  });

  it('leaves the panel row to the system browser while its pane is closed', async () => {
    const openUrl = vi.fn();
    await mount(
      <BrowserPaneContext.Provider
        value={{ openPane: vi.fn(), openUrl, isOpen: () => false }}>
        <ThreadPullRequestRow result={result} showRepo={false} />
      </BrowserPaneContext.Provider>,
    );

    expect(clickOn(container.querySelector('a'))).toBe(true);
    expect(openUrl).not.toHaveBeenCalled();
  });
});
