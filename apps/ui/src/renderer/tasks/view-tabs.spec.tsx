// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { ACTIVE_VIEW } from './board-views';
import { ViewTabs } from './view-tabs';

const openRoot = mountRoots();

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  ['draws the tabs where they fit', 500, 1],
  [
    'draws only the picker where they do not, so no tab lies under the counters beside it',
    200,
    0,
  ],
])('%s', (_, room, tabLists) => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(room);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(320);
  const { root, container } = openRoot();

  act(() => {
    root.render(
      <ViewTabs
        views={[]}
        viewId={ACTIVE_VIEW}
        onSelect={() => undefined}
        onRename={() => undefined}
        onDelete={() => undefined}
      />,
    );
  });

  expect(container.querySelectorAll('[role="tablist"]')).toHaveLength(tabLists);
  expect(container.querySelectorAll('[aria-label^="View:"]')).toHaveLength(
    1 - tabLists,
  );
});
