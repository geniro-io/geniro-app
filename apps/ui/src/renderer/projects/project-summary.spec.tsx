// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { aProject } from '../__fixtures__/projects';
import { ProjectSummary } from './project-summary';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const LONG_TEAM =
  '👩‍👩‍👧‍👦🚀 Команда сопровождения расчётов и отчётности северного направления';

function show(): HTMLElement {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <ProjectSummary
        project={aProject({ teamSlug: 'long' })}
        teams={[{ slug: 'long', name: LONG_TEAM }]}
        queue={null}
      />,
    );
  });
  return container;
}

describe('ProjectSummary', () => {
  it('lets a long team name give way with an ellipsis instead of widening the page', () => {
    const label = [...show().querySelectorAll('span')]
      .filter((el) => el.textContent === LONG_TEAM)
      .pop();

    expect(label?.classList.contains('truncate')).toBe(true);
    const row = label?.parentElement;
    expect(row?.classList.contains('min-w-0')).toBe(true);
    expect(row?.classList.contains('shrink-0')).toBe(false);
  });

  it('names the whole team in the tooltip of the cut label', () => {
    const label = [...show().querySelectorAll('span')]
      .filter((el) => el.textContent === LONG_TEAM)
      .pop();

    expect(label?.getAttribute('title')).toBe(LONG_TEAM);
  });

  it('cuts the folder before the team name when the line is too narrow', () => {
    const folder = show().querySelector('[data-slot="project-folder"]');

    expect(folder?.parentElement?.classList.contains('shrink-[1000]')).toBe(
      true,
    );
  });
});
