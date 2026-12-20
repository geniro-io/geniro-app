// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { ChatListHeader } from '../chats/chat-list-header';
import { ChatScopeFilter } from '../chats/chat-scope-filter';
import { NewChatButton } from '../chats/new-chat-button';
import { ExpandableTextarea } from './expandable-textarea';
import { QuickFilters } from './quick-filters';
import { RowActionsMenu } from './row-actions-menu';
import { ThreadActionButton, ThreadHeadIcon } from './thread-head';
import {
  PHONE_TOUCH_BAR_CLASS,
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from './ui/touch-reach';

vi.mock('./ui/md-editor', () => ({
  MdEditor: () => null,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();
const TALL = PHONE_TOUCH_REACH_TALL_CLASS.split(' ');

function wearsTallReach(el: Element | null | undefined, what: string): void {
  expect(el, what).toBeTruthy();
  const names = (el as HTMLElement).className.split(/\s+/);
  expect(names, what).toEqual(expect.arrayContaining(TALL));
  expect(names, what).not.toContain('max-sm:after:min-w-touch');
}

describe('the 40px phone press box of a dense toolbar', () => {
  it("draws the chat list header's ⋯ and new chat as 40px tiles on a phone, the saved configurations' arrow only from sm up", () => {
    const el = render(
      <ChatListHeader
        archived={false}
        onLeaveArchive={() => {}}
        filterControl={
          <ChatScopeFilter
            scope="active"
            onChange={() => {}}
            window={null}
            preset="any"
            onWindowChange={() => {}}
          />
        }
        newChat={
          <NewChatButton
            configs={[]}
            projects={[]}
            onNewChat={() => {}}
            onApply={() => {}}
            onCreate={() => {}}
            onManage={() => {}}
          />
        }
        onNewGroup={() => {}}
        onContinueSession={() => {}}
        filter="all"
        onFilter={() => {}}
        waitingCount={0}
        workingCount={0}
      />,
    );

    const chipRow = el.querySelector('[data-slot="quick-filters"]')!;
    expect(chipRow.className).toContain('max-sm:-mt-[3px]');
    expect(chipRow.className).toContain('max-sm:pt-[5px]');
    expect(chipRow.className).toContain('max-sm:pb-[11px]');
    const bar = el.querySelector(
      'button[aria-label="More list actions"]',
    )!.parentElement!;
    expect(bar.className.split(/\s+/)).toEqual(
      expect.arrayContaining(PHONE_TOUCH_BAR_CLASS.split(' ')),
    );
    expect(
      el
        .querySelector('button[aria-label="More list actions"]')!
        .getAttribute('data-size'),
    ).toBe('icon');
    wearsTallReach(
      el.querySelector('button[aria-label="Filter chats"]'),
      'Filter chats',
    );
    const newChat = el
      .querySelector('button[aria-label="New chat"]')!
      .className.split(/\s+/);
    expect(newChat).toContain('max-sm:size-touch');
    expect(newChat).toContain('max-sm:focus-visible:outline-offset-[-2px]');
    const saved = el
      .querySelector('button[aria-label="Saved configurations"]')!
      .className.split(/\s+/);
    expect(saved).toContain('max-sm:hidden');
    expect(saved).toEqual(expect.arrayContaining(TALL));
  });

  it("stands under the archive chip's ✕ with the tight box, so the chip's text keeps its press", () => {
    const el = render(
      <ChatListHeader
        archived
        onLeaveArchive={() => {}}
        filterControl={null}
        newChat={null}
        onNewGroup={() => {}}
        onContinueSession={() => {}}
        filter="all"
        onFilter={() => {}}
        waitingCount={0}
        workingCount={0}
      />,
    );

    const names = el
      .querySelector('button[aria-label="Leave the archive"]')!
      .className.split(/\s+/);
    expect(names).toContain('max-sm:after:w-[calc(100%+12px)]');
    expect(names).toContain('max-sm:after:h-touch');
  });

  it('stands under every quick filter chip and gives the scrolling row the room to hold it', () => {
    const el = render(
      <QuickFilters
        label="Show chats"
        filters={[
          { id: 'all', label: 'All' },
          { id: 'waiting', label: 'Waiting', count: 2 },
        ]}
        value="all"
        onSelect={() => {}}
      />,
    );

    const chips = [
      ...el.querySelectorAll('[data-slot="quick-filters"] button'),
    ];
    expect(chips).toHaveLength(2);
    for (const chip of chips) {
      wearsTallReach(chip, chip.textContent ?? 'chip');
    }
    const row = el.querySelector('[data-slot="quick-filters"]')!;
    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).toContain('max-sm:-my-[5px]');
    expect(row.className).toContain('max-sm:py-[5px]');
  });

  it('stands under a row ⋯ and a thread card icon, but not under the tile of a stacked footer', () => {
    const more = render(
      <RowActionsMenu
        label="More actions for Billing"
        items={[{ value: 'remove', label: 'Remove' }]}
        onSelect={() => {}}
      />,
    );
    wearsTallReach(more.querySelector('button[aria-haspopup="menu"]'), 'row ⋯');

    const icon = render(
      <ThreadHeadIcon
        slot="thread-head-go"
        label="Go to Billing"
        title="Go"
        icon={<span />}
        onClick={() => {}}
      />,
    );
    wearsTallReach(icon.querySelector('button'), 'thread head icon');

    const tile = render(
      <RowActionsMenu
        label="More actions for Billing"
        variant="secondary"
        items={[{ value: 'remove', label: 'Remove' }]}
        onSelect={() => {}}
      />,
    );
    expect(
      tile.querySelector('button[aria-haspopup="menu"]')!.className,
    ).not.toContain('max-sm:after:h-touch');
  });

  it('stands under a quiet thread action of the graph', () => {
    const quiet = render(
      <ThreadActionButton
        slot="thread-head-open-chat"
        label="Open the chat of Billing"
        title="Open"
        icon={<span />}
        onClick={() => {}}>
        Open chat
      </ThreadActionButton>,
    );
    wearsTallReach(quiet.querySelector('button'), 'quiet thread action');
  });

  it("stands under a text field's ⤢ without taking away its place in the corner", () => {
    const el = render(
      <ExpandableTextarea
        id="focus"
        title="Focus for this analysis"
        value=""
        onChange={() => {}}
      />,
    );

    const names = el
      .querySelector('button[aria-label="Expand Focus for this analysis"]')!
      .className.split(/\s+/);
    expect(names).toEqual(
      expect.arrayContaining(
        PHONE_TOUCH_REACH_CLASS.split(' ').filter(
          (name) => name !== 'relative',
        ),
      ),
    );
    expect(names).toContain('absolute');
    expect(names).not.toContain('relative');
  });
});
