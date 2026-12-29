// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RunConfig } from '../../shared/contracts';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { ChatListMenu } from '../chats/chat-list-menu';
import {
  pickSavedConfiguration,
  savedConfigurationGroups,
} from '../chats/new-chat-button';
import { PageHeader } from './page-header';
import { Button } from './ui/button';
import { PHONE_TOUCH_BAR_CLASS } from './ui/touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();
const BAR = PHONE_TOUCH_BAR_CLASS.split(' ');

const CONFIG = {
  id: 'c0a8f5d2-1111-4222-8333-944455556666',
  name: 'Review on main',
  target: 'claude',
  cwd: '/Users/dev/shop',
  projectId: null,
} as unknown as RunConfig;

afterEach(() => {
  vi.unstubAllGlobals();
});

const NOBODY = { agents: [], teams: [], projects: [] };

function menu(onPick = vi.fn()): HTMLElement {
  return render(
    <ChatListMenu
      show="all"
      onShow={() => {}}
      waitingCount={0}
      waitingFailed={false}
      workingCount={0}
      preset="any"
      onWindowChange={() => {}}
      projects={[]}
      projectId={null}
      onProjectChange={() => {}}
      onReset={() => {}}
      card={null}
      onNewGroup={() => {}}
      onContinueSession={() => {}}
      savedSetups={{
        groups: savedConfigurationGroups([CONFIG], NOBODY, []),
        onPick,
      }}
    />,
  );
}

const textOf = (el: Element): string => (el.textContent ?? '').trim();

describe('the phone header actions', () => {
  it('makes every action of a page header a 44px tile or 44px tall on a phone', () => {
    const el = render(
      <PageHeader
        title="Teams"
        column="px-[24px]"
        actions={
          <Button variant="ghost" size="icon" aria-label="More">
            ⋯
          </Button>
        }
      />,
    );
    const row = el.querySelector('button[aria-label="More"]')!.parentElement!;
    expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(BAR));
    expect(row.className.split(/\s+/)).toContain(
      'max-sm:[&_[data-slot=button]:focus-visible]:outline-offset-[-2px]',
    );
  });

  it('lists the saved setups in the chat list’s sheet on a phone and runs the pick', () => {
    stubPhoneViewport();
    const onPick = vi.fn();
    const el = menu(onPick);
    const rowOf = (text: string): HTMLElement | undefined =>
      [
        ...document.body.querySelectorAll<HTMLElement>(
          '[data-slot="composer-panel-row"]',
        ),
      ].find((row) => textOf(row).startsWith(text));
    act(() => {
      el.querySelector<HTMLButtonElement>(
        'button[aria-label="Filter chats"]',
      )!.click();
    });
    act(() => rowOf('Saved setups')!.click());
    expect(rowOf('New setup…')).toBeDefined();
    act(() => rowOf('Review on main')!.click());
    expect(onPick).toHaveBeenCalledWith(CONFIG.id);
  });

  it('applies, creates or manages from a saved configuration pick', () => {
    const actions = { onApply: vi.fn(), onCreate: vi.fn(), onManage: vi.fn() };
    pickSavedConfiguration(CONFIG.id, [CONFIG], actions);
    expect(actions.onApply).toHaveBeenCalledWith(CONFIG);
    const [commands] = savedConfigurationGroups([CONFIG], NOBODY, []).slice(-1);
    for (const item of commands!.items) {
      pickSavedConfiguration(item.value, [CONFIG], actions);
    }
    expect(actions.onCreate).toHaveBeenCalledTimes(1);
    expect(actions.onManage).toHaveBeenCalledTimes(1);
  });
});
