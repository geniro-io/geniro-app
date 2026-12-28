// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useWayBackOf, type WayBack } from './components/came-from';
import type { AppView } from './components/nav-rail';
import { useCameFrom } from './use-came-from';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Place = { view: AppView; id: string | null };

let container: HTMLDivElement;
let root: Root;
let shown: Place;
let shell: ReturnType<typeof useCameFrom>;
let wayBack: WayBack | null;
const returned = vi.fn<(place: Place) => void>();

function Shell(): null {
  shell = useCameFrom(() => {
    const at = shown;
    return {
      ...at,
      label: `${at.view} ${at.id}`,
      page: at.view,
      go: () => returned(at),
    };
  });
  wayBack = useWayBackOf(shell.cameFrom, shown.view, shown.id);
  return null;
}

const show = (view: AppView, id: string | null): void => {
  shown = { view, id };
  act(() => root.render(<Shell key="shell" />));
};
const follow = (view: AppView, id: string | null, opened = id): void => {
  act(() => shell.note(view, id));
  show(view, opened);
};

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
  returned.mockClear();
  show('chats', null);
});
afterEach(() => act(() => root.unmount()));

describe('the way back over links between screens', () => {
  it('leads through every link back to the first screen, then one level up', () => {
    show('projects', 'acme');
    follow('teams', 'crew');
    follow('agents', 'ada');
    expect(wayBack?.label).toBe('teams crew');

    act(() => wayBack!.go());
    expect(returned).toHaveBeenLastCalledWith({ view: 'teams', id: 'crew' });
    show('teams', 'crew');
    act(() => wayBack!.go());
    expect(returned).toHaveBeenLastCalledWith({ view: 'projects', id: 'acme' });
    show('projects', 'acme');
    expect(wayBack).toBeNull();
  });

  it('is gone once another item of the same page is opened by hand', () => {
    show('projects', 'acme');
    follow('teams', 'crew');
    show('teams', null);
    show('teams', 'crew');
    expect(wayBack).toBeNull();
  });

  it('waits for the item a link asked for while the page still shows another', () => {
    show('teams', 'other');
    show('projects', 'acme');
    act(() => shell.note('teams', 'crew'));
    show('teams', 'other');
    expect(wayBack).toBeNull();
    show('teams', 'crew');
    expect(wayBack).not.toBeNull();
  });

  it('takes the first item that opens where the link could not name it', () => {
    show('projects', 'acme');
    follow('agents', null, 'new-agent');
    expect(wayBack?.label).toBe('projects acme');
  });

  it('starts over when a section is chosen', () => {
    show('projects', 'acme');
    follow('teams', 'crew');
    act(() => shell.reset());
    expect(wayBack).toBeNull();
  });
});
