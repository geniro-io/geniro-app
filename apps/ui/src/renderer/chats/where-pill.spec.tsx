// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type GitInfo, PROFILE_COLORS } from '../../shared/contracts';
import { aProject } from '../__fixtures__/projects';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { WherePill, type WhereProject } from './where-pill';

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
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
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

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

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
});
