// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import type * as remoteSessionModule from '../remote/remote-session';
import type { ChatPlace } from './chat-place-menu';
import { type HeaderActionProps, HeaderActionsFoot } from './header-actions';
import { systemChatActions } from './system-chat-actions';

const remote = vi.hoisted(() => ({ value: false }));

vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isRemoteRuntime: () => remote.value,
}));

const render = mountIntoDocument();

afterEach(() => {
  remote.value = false;
});

const place = (over: Partial<ChatPlace> = {}): ChatPlace => ({
  runId: 'r1',
  archived: false,
  pinned: false,
  color: null,
  groupId: null,
  groups: [{ id: 'g1', name: 'Work', color: 'blue' }],
  onSetPinned: vi.fn(),
  onSetGroup: vi.fn(),
  ...over,
});

const EVERY_ACTION = {
  onSearch: vi.fn(),
  onRename: vi.fn(),
  onToggleBrowser: vi.fn(),
  onToggleTerminal: vi.fn(),
  onAnalyze: vi.fn(),
  onReflect: vi.fn(),
  onExport: vi.fn(),
  onTimeline: vi.fn(),
  onTimeAndCost: vi.fn(),
  onProcesses: vi.fn(),
  onNotes: vi.fn(),
  onArchive: vi.fn(),
} satisfies HeaderActionProps;

const rows = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll('button'),
];
const row = (el: HTMLElement, label: string): HTMLButtonElement | undefined =>
  rows(el).find((each) => each.textContent?.startsWith(label));

describe('HeaderActionsFoot', () => {
  it('leaves out the pages the Details list above it', () => {
    const el = render(<HeaderActionsFoot {...EVERY_ACTION} />);

    expect(row(el, 'Search in this chat')).toBeDefined();
    expect(row(el, 'Processes')).toBeDefined();
    for (const page of ['History', 'Time and cost', 'Notes']) {
      expect(row(el, page)).toBeUndefined();
    }
  });

  it('says the browser and the terminal are on the Mac of a paired phone, with no row for them', () => {
    remote.value = true;
    const el = render(<HeaderActionsFoot {...EVERY_ACTION} />);

    expect(row(el, 'Browser')).toBeUndefined();
    expect(row(el, 'Terminal')).toBeUndefined();
    expect(el.textContent).toContain('open on your Mac');
  });

  it('turns the automatic fixes with a switch', () => {
    const toggle = vi.fn();
    const el = render(
      <HeaderActionsFoot
        fixPullRequests={{ on: true, disabled: false, toggle }}
      />,
    );
    const control = el.querySelector<HTMLButtonElement>('[role="switch"]')!;

    expect(control.getAttribute('aria-checked')).toBe('true');
    act(() => control.click());
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('pins the chat at once, and asks which group to move it to', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const chat = place();
    const el = render(<HeaderActionsFoot place={chat} />);

    act(() => row(el, 'Pin to top of group')!.click());
    expect(chat.onSetPinned).toHaveBeenCalledWith('r1', true);

    act(() => row(el, 'Move to group')!.click());
    const work = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-slot="composer-panel-row"]',
      ),
    ].find((each) => each.textContent === 'Work')!;
    act(() => work.click());
    expect(chat.onSetGroup).toHaveBeenCalledWith('r1', 'g1');
    vi.unstubAllGlobals();
  });

  it('asks before Start over, and starts over only on the confirm', () => {
    const onStartOver = vi.fn();
    const el = render(
      <HeaderActionsFoot
        systemKind="Team builder"
        systemActions={systemChatActions('builder', {
          onNewAnalysis: vi.fn(),
          onNewSystemAnalysis: vi.fn(),
          onStartOver,
        })}
      />,
    );

    act(() => row(el, 'Start over')!.click());
    expect(onStartOver).not.toHaveBeenCalled();

    const confirm = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ].filter((button) => button.textContent?.trim() === 'Start over');
    act(() => confirm.at(-1)!.click());
    expect(onStartOver).toHaveBeenCalledTimes(1);
  });
});
