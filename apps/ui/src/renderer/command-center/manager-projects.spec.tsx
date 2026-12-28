// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_SETTINGS } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import type { WhereProject } from '../chats/where-pill';
import { createLiveValue } from '../components/live-value';
import type { DaemonApis } from '../daemon-api';
import { EMPTY_INBOX, type InboxView } from './inbox-store';
import { ManagerProjects } from './manager-projects';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const listProjectChats = vi.fn();
const reopenProjectChat = vi.fn();
const APIS = {
  projects: { listProjectChats, reopenProjectChat },
  capabilities: { getCapabilities: () => Promise.resolve({ agents: [] }) },
  agents: {},
} as unknown as DaemonApis;

const PROJECTS: WhereProject[] = ['web', 'api'].map((id) => ({
  id,
  name: id,
  folder: `/code/${id}`,
  taskAgent: 'claude',
  taskTeamId: null,
  color: 'teal',
}));
const VIEW = createLiveValue<InboxView>({
  ...EMPTY_INBOX,
  projectWaits: { web: 2 },
});
const chat = (runId: string, archivedAt: string | null = null): object => ({
  runId,
  archivedAt,
  createdAt: '2026-12-01T10:00:00Z',
  status: 'completed',
  agentKind: 'claude',
  model: null,
});

let container: HTMLDivElement;
let root: Root;
const onOpenThread = vi.fn();
const onOpenAll = vi.fn();

const draw = (active = true, current?: string): Promise<void> =>
  act(async () =>
    root.render(
      <ManagerProjects
        apis={APIS}
        view={VIEW}
        projects={PROJECTS}
        current={current}
        active={active}
        onOpenAll={onOpenAll}
        onOpenThread={onOpenThread}
      />,
    ),
  );
const options = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[role="option"]'),
];
const pick = async (name: string): Promise<void> => {
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[data-slot="manager-projects"]')
      ?.click(),
  );
  await act(async () =>
    options()
      .find((option) => option.textContent?.startsWith(name))
      ?.click(),
  );
};

beforeEach(() => {
  stubResizeObserver();
  window.geniro = createPreloadStub({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS }),
  });
  onOpenThread.mockReset();
  onOpenAll.mockReset();
  listProjectChats.mockReset();
  reopenProjectChat.mockReset().mockResolvedValue({});
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('ManagerProjects', () => {
  it('names every project and how many of its threads wait', async () => {
    await draw();
    await act(async () => container.querySelector('button')?.click());
    expect(options().map((option) => option.textContent)).toEqual([
      'All projects',
      'web2 need you',
      'api',
    ]);
  });

  it('is a sheet from the bottom on a phone, with the same rows, the current one ticked', async () => {
    stubPhoneViewport();
    await draw(true, 'web');
    await act(async () => container.querySelector('button')?.click());
    const sheet = document.querySelector('[data-slot="bottom-sheet"]');
    const rows = [
      ...(sheet?.querySelectorAll('[role="menuitemcheckbox"]') ?? []),
    ];
    expect(rows.map((row) => row.textContent)).toEqual([
      'All projects',
      'web2 need you',
      'api',
    ]);
    expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);

    await act(async () => (rows[0] as HTMLElement).click());
    expect(onOpenAll).toHaveBeenCalledOnce();
    expect(container.querySelector('button')?.ariaExpanded).toBe('false');
  });

  it('opens the newest chat of the picked project that is not archived', async () => {
    listProjectChats.mockResolvedValue({
      chats: [
        chat('put-away', '2026-12-02T10:00:00Z'),
        chat('newest'),
        chat('older'),
      ],
    });
    await draw();
    await pick('web');
    expect(listProjectChats).toHaveBeenCalledWith({ projectId: 'web' });
    expect(reopenProjectChat).toHaveBeenCalledWith({
      projectId: 'web',
      runId: 'newest',
    });
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('newest');
  });

  it('sets up a first chat when the project has none left out of the archive', async () => {
    listProjectChats.mockResolvedValue({
      chats: [chat('put-away', '2026-12-02T10:00:00Z')],
    });
    await draw();
    await pick('api');
    expect(
      document.querySelector('[data-slot="change-chat-setup"]'),
    ).not.toBeNull();
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it('says why a project’s chat did not open and tries again', async () => {
    listProjectChats
      .mockRejectedValueOnce(new Error('the daemon is away'))
      .mockResolvedValue({ chats: [chat('newest')] });
    await draw();
    await pick('web');
    const failed = document.querySelector('[data-slot="change-chat-failed"]');
    expect(failed).not.toBeNull();
    await act(async () =>
      [...(failed?.querySelectorAll('button') ?? [])]
        .find((button) => button.textContent === 'Try again')
        ?.click(),
    );
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('newest');
  });

  it('stands on the project in its own chat: All projects leads back to the manager, the same project nowhere', async () => {
    await draw(true, 'web');
    expect(
      container
        .querySelector('[data-slot="manager-projects"]')
        ?.getAttribute('aria-label'),
    ).toBe('Projects: web');

    await pick('web');
    expect(onOpenAll).not.toHaveBeenCalled();
    expect(listProjectChats).not.toHaveBeenCalled();

    await pick('All projects');
    expect(onOpenAll).toHaveBeenCalledTimes(1);
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it('opens nothing once the reader has left the manager', async () => {
    let answer: (value: object) => void = () => undefined;
    listProjectChats.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await draw();
    await pick('web');
    await draw(false);
    await act(async () => answer({ chats: [chat('newest')] }));
    expect(onOpenThread).not.toHaveBeenCalled();
  });
});
