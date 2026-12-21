// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { type GitInfo, PROFILE_COLORS } from '../../shared/contracts';
import { aProject } from '../__fixtures__/projects';
import { mountRoots } from '../__tests__/mount-into-document';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import type * as remoteRemoteSessionModule from '../remote/remote-session';
import { WherePill, type WhereProject } from './where-pill';

// jsdom has no preload bridge, so the runtime check reads every spec as a
// paired phone; this file is the Mac's pill unless a test says it is a phone.
const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteRemoteSessionModule>()),
  isRemoteRuntime: () => runtime.remote,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PROJECTS: WhereProject[] = [
  aProject({
    id: 'p-atlas',
    name: 'Atlas',
    folder: '/Users/me/code/atlas-web',
  }),
  aProject({
    id: 'p-geniro',
    name: 'Geniro app',
    folder: '/Users/me/code/geniro-app',
  }),
];

const GIT: GitInfo = {
  isRepo: true,
  branch: 'main',
  branches: ['main', 'release/4.12'],
  worktrees: [],
  dirty: false,
  worktreeOf: null,
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(
  props: Partial<React.ComponentProps<typeof WherePill>> = {},
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <WherePill
        projects={PROJECTS}
        projectId="p-atlas"
        onProjectChange={() => {}}
        folder="/Users/me/code/atlas-web"
        recentFolders={[
          '/Users/me/code/atlas-web',
          '/Users/me/code/geniro-app',
        ]}
        onChooseFolder={() => {}}
        onBrowseFolder={() => {}}
        git={GIT}
        onSwitchBranch={() => {}}
        {...props}
      />,
    );
  });
  return container;
}

const openRoot = mountRoots();

const pill = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-slot="where-pill"]')!;

const press = (el: Element): void => {
  act(() => {
    (el as HTMLElement).click();
  });
};

const rowNamed = (el: HTMLElement, label: string): HTMLElement =>
  [
    ...el.querySelectorAll<HTMLElement>('[data-slot="composer-panel-row"]'),
  ].find((row) => row.textContent?.includes(label))!;

describe('WherePill on a narrow screen', () => {
  const classes = (el: Element): string[] => el.className.split(' ');

  it('can shrink with its container, so long folder and branch names truncate instead of spilling off', () => {
    const el = render({
      projects: [],
      projectId: null,
      folder: '/Users/me/code/acme-platform-web-frontend-monorepo',
      git: { ...GIT, branch: 'feature/sign-in-redirect-loop-on-mobile' },
    });
    const button = pill(el);

    expect(classes(button)).toEqual(
      expect.arrayContaining(['max-w-full', 'shrink']),
    );
    expect(classes(button)).not.toContain('shrink-0');
    expect(classes(button.parentElement!)).toEqual(
      expect.arrayContaining(['min-w-0', 'max-w-full']),
    );
    const span = (name: string): Element =>
      [...button.querySelectorAll('span')].find(
        (node) => node.textContent === name,
      )!;
    expect(classes(span('acme-platform-web-frontend-monorepo'))).toEqual(
      expect.arrayContaining(['truncate', 'max-sm:shrink-0']),
    );
    expect(classes(span('feature/sign-in-redirect-loop-on-mobile'))).toEqual(
      expect.arrayContaining(['truncate', 'min-w-0']),
    );
  });
});

describe('WherePill', () => {
  it('names the project and the branch the run starts in', () => {
    const el = render();
    expect(pill(el).textContent).toContain('in');
    expect(pill(el).textContent).toContain('Atlas');
    expect(pill(el).textContent).toContain('main');
  });

  it('draws the project dot in the colour the app gives that project', () => {
    const el = render();
    const dot = el.querySelector<HTMLElement>(
      '[data-slot="where-pill"] [aria-hidden="true"]',
    );
    expect(dot?.className).toContain(PALETTE_DOT_CLASS[PROFILE_COLORS[0]]);
  });

  it('names the folder when no project applies', () => {
    const el = render({ projectId: null });
    expect(pill(el).textContent).toContain('atlas-web');
    expect(pill(el).textContent).not.toContain('Atlas');
  });

  it('choosing None under Project clears the project', () => {
    const onProjectChange = vi.fn();
    const el = render({ onProjectChange });
    press(pill(el));
    press(rowNamed(el, 'Project'));
    const none = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((option) => option.textContent?.includes('None'))!;
    press(none);
    expect(onProjectChange).toHaveBeenCalledWith(null);
  });

  it('Choose folder… under Folder opens the native dialog', () => {
    const onBrowseFolder = vi.fn();
    const el = render({ onBrowseFolder });
    press(pill(el));
    press(rowNamed(el, 'Folder'));
    const browse = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((option) => option.textContent?.includes('Choose folder'))!;
    press(browse);
    expect(onBrowseFolder).toHaveBeenCalledTimes(1);
  });

  it('keeps Choose folder… greyed on a phone, naming the Mac, and never opens the dialog', () => {
    runtime.remote = true;
    onTestFinished(() => {
      runtime.remote = false;
    });
    const onBrowseFolder = vi.fn();
    const onChooseFolder = vi.fn();
    const el = render({ onBrowseFolder, onChooseFolder });
    press(pill(el));
    press(rowNamed(el, 'Folder'));
    const rows = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ];
    const browse = rows.find((option) =>
      option.textContent?.includes('Choose folder'),
    )!;
    expect(browse.disabled).toBe(true);
    expect(browse.textContent).toContain('On your Mac');
    press(browse);
    expect(onBrowseFolder).not.toHaveBeenCalled();

    const recent = rows.find((option) =>
      option.textContent?.includes('geniro-app'),
    )!;
    expect(recent.disabled).toBe(false);
    press(recent);
    expect(onChooseFolder).toHaveBeenCalledWith('/Users/me/code/geniro-app');
  });
});
