// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  parsePluginsChanged,
  type PluginsChangedEvent,
} from '../daemon-client';
import { usePluginNotifications } from './use-plugin-notifications';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();
let tell: (event: PluginsChangedEvent) => void;
let watching: boolean;
const notify = vi.fn().mockResolvedValue(undefined);
const client = {
  onPluginsChanged: (listener: typeof tell) => {
    tell = listener;
    return () => undefined;
  },
};

function Host(): null {
  usePluginNotifications({ client, watching: () => watching });
  return null;
}

beforeEach(async () => {
  notify.mockClear();
  watching = false;
  window.geniro = createPreloadStub({ notify });
  const { root } = openRoot();
  await act(async () => root.render(<Host />));
});

const event = (payload: unknown): PluginsChangedEvent =>
  parsePluginsChanged(payload)!;

it('names the plugin and how much it wrote, and is silent for a run that wrote nothing', () => {
  tell(event({ slug: 'day-summary' }));
  expect(notify).not.toHaveBeenCalled();

  tell(
    event({
      slug: 'day-summary',
      message: { id: 'm1', name: 'Day summary', items: 4 },
    }),
  );

  expect(notify).toHaveBeenCalledExactlyOnceWith({
    kind: 'plugin',
    runId: '',
    title: 'Day summary',
    body: '4 items in the manager’s chat',
  });
});

it('marks one the user watches arrive, so main posts no banner', () => {
  watching = true;
  tell(
    event({ slug: 'd', message: { id: 'm1', name: 'Day summary', items: 1 } }),
  );

  expect(notify.mock.calls[0]?.[0]).toMatchObject({ watched: true });
});
