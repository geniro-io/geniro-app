// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RunConfig } from '../../shared/contracts';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { ChatListHeader } from '../chats/chat-list-header';
import {
  NewChatButton,
  pickSavedConfiguration,
  savedConfigurationGroups,
} from '../chats/new-chat-button';
import { InboxToggle } from '../command-center/inbox-toggle';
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

function header(onPick = vi.fn()): HTMLElement {
  return render(
    <ChatListHeader
      archived={false}
      onLeaveArchive={() => {}}
      filterControl={null}
      newChat={
        <NewChatButton
          configs={[CONFIG]}
          projects={[]}
          onNewChat={() => {}}
          onApply={() => {}}
          onCreate={() => {}}
          onManage={() => {}}
        />
      }
      onNewGroup={() => {}}
      onContinueSession={() => {}}
      savedConfigurations={{
        groups: savedConfigurationGroups([CONFIG], []),
        onPick,
      }}
      filter="all"
      onFilter={() => {}}
      waitingCount={0}
      workingCount={0}
    />,
  );
}

const textOf = (el: Element): string => (el.textContent ?? '').trim();

describe('the phone header actions', () => {
  it('makes every action of a page header a 40px tile or 40px tall on a phone', () => {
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

  it('lists the saved configurations in the chat list ⋯ sheet on a phone and runs the pick', () => {
    stubPhoneViewport();
    const onPick = vi.fn();
    const el = header(onPick);
    act(() => {
      el.querySelector<HTMLButtonElement>(
        'button[aria-label="More list actions"]',
      )!.click();
    });
    const rows = [
      ...document.body.querySelectorAll(
        '[role="option"], [role="menuitem"], button',
      ),
    ];
    const row = rows.find((item) => textOf(item).startsWith('Review on main'));
    expect(row, 'the configuration row').toBeTruthy();
    expect(
      rows.some((item) => textOf(item).startsWith('New configuration…')),
    ).toBe(true);
    act(() => {
      (row as HTMLElement).click();
    });
    expect(onPick).toHaveBeenCalledWith(CONFIG.id);
  });

  it('leaves the saved configurations out of the ⋯ menu from sm up, where the arrow lists them', () => {
    const el = header();
    act(() => {
      el.querySelector<HTMLButtonElement>(
        'button[aria-label="More list actions"]',
      )!.click();
    });
    const rows = [
      ...document.body.querySelectorAll(
        '[role="option"], [role="menuitem"], button',
      ),
    ];
    expect(rows.some((item) => textOf(item).startsWith('Review on main'))).toBe(
      false,
    );
  });

  it('applies, creates or manages from a saved configuration pick', () => {
    const actions = { onApply: vi.fn(), onCreate: vi.fn(), onManage: vi.fn() };
    pickSavedConfiguration(CONFIG.id, [CONFIG], actions);
    expect(actions.onApply).toHaveBeenCalledWith(CONFIG);
    const [commands] = savedConfigurationGroups([CONFIG], []).slice(-1);
    for (const item of commands!.items) {
      pickSavedConfiguration(item.value, [CONFIG], actions);
    }
    expect(actions.onCreate).toHaveBeenCalledTimes(1);
    expect(actions.onManage).toHaveBeenCalledTimes(1);
  });

  it('draws the Inbox on a phone 40px tall and at least 40px wide', () => {
    const el = render(
      <InboxToggle
        count={3}
        split="3 questions"
        open={false}
        phone
        onOpen={() => {}}
      />,
    );
    const names = el.querySelector('button')!.className.split(/\s+/);
    expect(names).toEqual(expect.arrayContaining(['h-touch', 'min-w-touch']));
  });
});
