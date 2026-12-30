// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  GeniroApi,
  PullRequestInfo,
  PullRequestMergeFacts,
  PullRequestMergeResult,
  PullRequestRefResult,
} from '../../shared/contracts';
import { pullRequestLabel } from '../../shared/pull-request-ref';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import {
  PULL_REQUEST_HEAD,
  PULL_REQUEST_URL,
  pullRequestResult,
} from '../__fixtures__/pull-request-follows';
import { mountRoots } from '../__tests__/mount-into-document';
import { PullRequestLine } from './pull-request-entry';
import { pullRequestLineOf } from './pull-request-line';
import { announcePullRequestMerged } from './pull-request-merges';
import { usePullRequestMerge } from './use-pull-request-merge';
import { useThreadPullRequests } from './use-thread-pull-requests';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const NEWER = 'b'.repeat(40);

const FACTS: PullRequestMergeFacts = {
  account: 'alex-rivera',
  headSha: PULL_REQUEST_HEAD,
  title: 'Fix the retry worker',
  head: 'fix/retry',
  base: 'main',
  checks: 'All 6 checks passed',
  optionalFailed: false,
  approvedBy: ['dana'],
  skipReview: false,
  methods: ['squash', 'merge'],
  method: 'squash',
  project: null,
};

const REVIEW_MISSING = { review: 'required', maySkipReview: true } as const;

const readMerge = vi.fn<GeniroApi['readPullRequestMerge']>();
const merge = vi.fn<GeniroApi['mergePullRequest']>();
const readStates = vi.fn<GeniroApi['getPullRequestsByRef']>();
/** What the host lists; a test changes it to push a commit or land the merge. */
let onHost: PullRequestInfo;

const openRoot = mountRoots();

beforeEach(() => {
  announcePullRequestMerged(PULL_REQUEST_URL);
  onHost = pullRequestResult().pullRequest!;
  readMerge.mockReset().mockResolvedValue(FACTS);
  merge.mockReset();
  readStates
    .mockReset()
    .mockImplementation(async (refs) =>
      refs.map((ref): PullRequestRefResult => ({ ref, pullRequest: onHost })),
    );
  window.geniro = createPreloadStub({
    readPullRequestMerge: readMerge,
    mergePullRequest: merge,
    getPullRequestsByRef: readStates,
  });
});

const RUNS = [
  {
    pullRequests: [
      { owner: 'o', repo: 'r', number: 482, url: PULL_REQUEST_URL, seq: 1 },
    ],
  },
];

/** A thread's list with its row, as a screen wires it, and the state it holds. */
function Thread({ working = false }: { working?: boolean }): React.JSX.Element {
  const { byKey, refresh } = useThreadPullRequests(RUNS);
  const { merging, dialog } = usePullRequestMerge({
    runId: 'run-1',
    working,
    refresh,
  });
  const [result] = [...byKey.values()];
  const info = result?.pullRequest ?? null;
  const line =
    result === undefined
      ? null
      : pullRequestLineOf(info, null, {
          ref: result.ref,
          merge: merging.byUrl.get(PULL_REQUEST_URL),
          now: Date.now(),
        });
  return (
    <>
      <div data-row>
        {info?.state}{' '}
        {line === null || info === null || result === undefined ? null : (
          <PullRequestLine
            line={line}
            label={pullRequestLabel(result.ref, false)}
            url={PULL_REQUEST_URL}
            onSend={() => undefined}
            onMerge={() => merging.open(result.ref, info)}
          />
        )}
      </div>
      {dialog}
    </>
  );
}

const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

async function openDialog(
  props: { working?: boolean } = {},
  button = 'Merge',
): Promise<void> {
  const { root } = openRoot();
  act(() => root.render(<Thread {...props} />));
  await settle();
  press(button);
  await settle();
}

const dialog = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[role="dialog"]');
/** The last one: an unseen copy of the dialog's loading state stands before it. */
const mergingAs = (): string | undefined =>
  [...document.querySelectorAll('[data-slot="merge-account"]')].at(-1)
    ?.textContent;
const row = (): string =>
  document.querySelector('[data-row]')?.textContent.trim() ?? '';

function press(name: string, within: ParentNode = document): void {
  const button = [...within.querySelectorAll('button')].find(
    (candidate) => candidate.textContent.trim() === name,
  );
  act(() => button!.click());
}

function pressAt(name: string, clientX: number): void {
  const button = [...dialog()!.querySelectorAll('button')].find(
    (candidate) => candidate.textContent.trim() === name,
  );
  act(() => {
    button!.dispatchEvent(new MouseEvent('click', { clientX, bubbles: true }));
  });
}

const pressInDialog = async (name: string): Promise<void> => {
  press(name, dialog()!);
  await settle();
};

const refusal = (
  over: Partial<Extract<PullRequestMergeResult, { status: 'refused' }>> = {},
): PullRequestMergeResult => ({
  status: 'refused',
  reason: 'head-changed',
  text: 'a new commit arrived',
  ...over,
});

describe('merging from a thread', () => {
  it('merges nothing before the press in the dialog, then exactly the commit and the way it showed', async () => {
    merge.mockResolvedValue({ status: 'merged' });
    await openDialog();

    expect(merge).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('All 6 checks passed');
    expect(dialog()?.textContent).toContain(PULL_REQUEST_HEAD.slice(0, 7));

    onHost = { ...onHost, state: 'merged' };
    await pressInDialog('Merge');

    expect(merge).toHaveBeenCalledExactlyOnceWith({
      ref: expect.objectContaining({ url: PULL_REQUEST_URL }),
      runId: 'run-1',
      account: 'alex-rivera',
      headSha: PULL_REQUEST_HEAD,
      base: 'main',
      choice: { method: 'squash' },
      skipReview: false,
    });
    expect(dialog()).toBeNull();
    expect(row()).toBe('merged');
  });

  it('names the account it merges as while it still reads, and the one it read once a project uses another', async () => {
    onHost = { ...onHost, account: 'alex-rivera' };
    readMerge.mockReturnValueOnce(new Promise(() => {}));
    await openDialog();
    expect(mergingAs()).toBe('Merging as alex-rivera');
    await pressInDialog('Cancel');

    readMerge.mockResolvedValue({ ...FACTS, account: 'alex-work' });
    press('Merge');
    await settle();
    expect(mergingAs()).toBe('Merging as alex-work');
  });

  it('names no account where gh decides', async () => {
    readMerge.mockResolvedValue({ ...FACTS, account: null });
    await openDialog();
    expect(mergingAs()).toBeUndefined();
  });

  it('names a merge without review for what it is, and only then asks for one', async () => {
    onHost = { ...onHost, landing: { ...onHost.landing!, ...REVIEW_MISSING } };
    readMerge.mockResolvedValue({
      ...FACTS,
      approvedBy: [],
      skipReview: true,
    });
    merge.mockResolvedValue({ status: 'merged' });
    await openDialog({}, 'Merge…');

    expect(dialog()?.textContent).toContain('GitHub lets your account skip');
    await pressInDialog('Merge without review');

    expect(merge).toHaveBeenCalledWith(
      expect.objectContaining({ skipReview: true }),
    );
  });

  it('gives the reason and only a way to the host when it cannot be merged', async () => {
    readMerge.mockResolvedValue({
      unavailable: 'Another rule on GitHub also blocks this merge.',
    });
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    await openDialog();

    expect(dialog()?.textContent).toContain('Another rule on GitHub');
    await pressInDialog('Open on GitHub');

    expect(opened).toHaveBeenCalledWith(
      PULL_REQUEST_URL,
      '_blank',
      expect.anything(),
    );
    expect(merge).not.toHaveBeenCalled();
    opened.mockRestore();
  });

  it('never turns the button the user is about to press into a merge past the review, and reads the row again', async () => {
    readMerge.mockResolvedValue({ ...FACTS, skipReview: true });
    await openDialog();

    expect(dialog()?.textContent).toContain('needs an approving review now');
    await pressInDialog('Merge');
    expect(merge).not.toHaveBeenCalled();
    expect(readStates).toHaveBeenCalledTimes(2);
  });

  it('keeps a refusal on screen with no merge to press, asks anew about the commit it then reads, and shows it on the row until the pull request changes', async () => {
    merge.mockResolvedValueOnce(refusal());
    await openDialog();
    readMerge.mockResolvedValue({ ...FACTS, headSha: NEWER });
    await pressInDialog('Merge');

    expect(dialog()?.textContent).toContain('a new commit arrived');
    expect(row()).toContain('GitHub refused: a new commit arrived');
    await pressInDialog('Merge');
    expect(merge).toHaveBeenCalledOnce();

    // Away from the Merge button, where a second quick press is swallowed.
    pressAt('Check again', 200);
    await settle();
    expect(dialog()?.textContent).toContain(NEWER.slice(0, 7));

    merge.mockResolvedValueOnce(refusal({ text: 'the policy prohibits it' }));
    await pressInDialog('Merge');
    expect(merge).toHaveBeenLastCalledWith(
      expect.objectContaining({ headSha: NEWER }),
    );

    onHost = { ...onHost, headRefOid: NEWER };
    await pressInDialog('Cancel');
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(row()).toContain('GitHub refused: the policy prohibits it');
  });

  it('offers the merge again at once when the Mac never answered the press', async () => {
    merge.mockRejectedValueOnce(new Error('Failed to fetch'));
    await openDialog();
    await pressInDialog('Merge');

    expect(dialog()).toBeNull();
    expect(row()).toContain('Your Mac did not answer');

    press('Merge');
    await settle();
    merge.mockResolvedValueOnce({ status: 'unknown' });
    await pressInDialog('Merge');
    expect(merge).toHaveBeenCalledTimes(2);
  });

  it('waits on a merge the host did not confirm, and takes it from another device or a later answer', async () => {
    merge.mockResolvedValue({ status: 'unknown' });
    await openDialog();
    await pressInDialog('Merge');

    expect(dialog()).toBeNull();
    expect(row()).toContain('Merging…');

    onHost = { ...onHost, state: 'merged' };
    act(() => announcePullRequestMerged(PULL_REQUEST_URL));
    await settle();
    expect(row()).toBe('merged');
  });

  it('says so when the agent still works in the thread', async () => {
    await openDialog({ working: true });

    expect(dialog()?.textContent).toContain('still working');
  });
});
