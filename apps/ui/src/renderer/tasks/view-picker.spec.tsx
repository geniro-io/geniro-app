// @vitest-environment jsdom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { ACTIVE_VIEW, EPICS_VIEW } from './board-views';
import { ViewPicker } from './view-picker';

const openRoot = mountRoots();

it('names the open view on its one button and lists the big tasks beside the views', () => {
  const onSelect = vi.fn();
  const { root, container } = openRoot();
  act(() => {
    root.render(
      <ViewPicker
        views={[]}
        viewId={ACTIVE_VIEW}
        withEpics
        onSelect={onSelect}
        onRename={() => undefined}
        onDelete={() => undefined}
      />,
    );
  });

  const trigger = container.querySelector<HTMLButtonElement>(
    '[aria-label="View: Active"]',
  );
  act(() => trigger!.click());
  const options = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ];
  expect(options.map((option) => option.textContent)).toEqual([
    'All tasks',
    'Active',
    'Later',
    'Big tasks',
  ]);
  act(() => options[3]!.click());
  expect(onSelect).toHaveBeenCalledWith(EPICS_VIEW);
});
