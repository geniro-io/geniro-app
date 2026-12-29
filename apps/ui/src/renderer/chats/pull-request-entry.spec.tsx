// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { PullRequestRefResult } from '../../shared/contracts';
import {
  CLEAR_LANDING,
  PULL_REQUEST_URL as URL,
  pullRequestFixing as fixing,
  pullRequestResult as result,
} from '../__fixtures__/pull-request-follows';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  PullRequestEntry,
  type PullRequestFixing,
  PullRequestListFixHeader,
} from './pull-request-entry';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

function draw(node: React.ReactNode): HTMLElement {
  const { root, container } = openRoot();
  act(() => root.render(node));
  return container;
}

const entry = (
  shown: PullRequestRefResult,
  how: PullRequestFixing,
): HTMLElement =>
  draw(<PullRequestEntry result={shown} showRepo={false} fixing={how} />);

const switchOf = (el: HTMLElement): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>('[data-slot="pull-request-fix-switch"]');

describe('the Merge button of a pull request', () => {
  const mergeOf = (el: HTMLElement): HTMLButtonElement | undefined =>
    [...el.querySelectorAll('button')].find((button) =>
      button.textContent.startsWith('Merge'),
    );

  it('asks before anything is merged, and takes no press on an archived thread or while one is under way', () => {
    const openMerge = vi.fn();
    const shown = result();
    const how = fixing({ openMerge });

    const press = (drawn: HTMLElement): void => {
      const button = mergeOf(drawn)!;
      act(() => button.click());
    };

    press(entry(shown, how));
    expect(openMerge).toHaveBeenCalledExactlyOnceWith(
      shown.ref,
      shown.pullRequest,
    );

    press(entry(shown, { ...how, archived: true }));
    press(
      entry(shown, {
        ...how,
        merging: {
          ...how.merging,
          byUrl: new Map([[URL, { phase: 'merging' }]]),
        },
      }),
    );
    expect(openMerge).toHaveBeenCalledOnce();
  });
});

describe('the automatic-fix switch of a pull request', () => {
  it('sits beside the link, not inside it, is named by the number and changes the pull request when pressed', () => {
    const setFix = vi.fn();
    const el = entry(result(), fixing({ setFix }));

    const control = switchOf(el)!;
    expect(control.getAttribute('aria-label')).toBe('Fix #482 automatically');
    expect(control.closest('a')).toBeNull();

    act(() => control.click());

    expect(setFix).toHaveBeenCalledWith(URL, false);
  });

  it('is offered on an open pull request of the user, also one the host says nothing about or another thread is told of', () => {
    expect(switchOf(entry(result({ landing: null }), fixing()))).not.toBeNull();
    expect(
      switchOf(entry(result(), fixing({ follow: { elsewhere: true } }))),
    ).not.toBeNull();
    expect(
      switchOf(
        entry(result({ landing: { ...CLEAR_LANDING, mine: false } }), fixing()),
      ),
    ).toBeNull();
    expect(switchOf(entry(result({ state: 'merged' }), fixing()))).toBeNull();
    expect(
      switchOf(entry(result(), fixing({ follow: { phase: 'ended' } }))),
    ).toBeNull();
  });

  it('stays in sight but cannot be pressed on an archived thread', () => {
    const setFix = vi.fn();
    const control = switchOf(
      entry(result(), fixing({ archived: true, setFix })),
    )!;

    expect(control.disabled).toBe(true);
    act(() => control.click());
    expect(setFix).not.toHaveBeenCalled();
  });

  it('stands the thread switch over a list only while a row of it has one', () => {
    const header = (shown: PullRequestRefResult): Element | null =>
      draw(
        <PullRequestListFixHeader results={[shown]} fixing={fixing()} />,
      ).querySelector('[data-slot="pull-request-fix-header"]');

    expect(header(result())).not.toBeNull();
    expect(
      header(result({ landing: { ...CLEAR_LANDING, mine: false } })),
    ).toBeNull();
  });
});
