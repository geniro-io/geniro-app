// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import type { UpdateController } from '../updates/use-update-state';
import { AppUpdateActions } from './app-update-actions';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const press = (label: string): Promise<void> =>
  act(async () =>
    [...document.querySelectorAll('button')]
      .find((node) => node.textContent === label)!
      .click(),
  );

describe('AppUpdateActions', () => {
  it.each([
    [3, '3 chats are working'],
    [null, 'Chats at work stop for the restart'],
  ])(
    'restarts only from the card, which says what stops (count %s)',
    async (working, words) => {
      const relaunch = vi.fn(() => Promise.resolve());
      render(
        <AppUpdateActions
          update={
            {
              state: { phase: 'ready', currentVersion: '2.4.0' },
              relaunch,
            } as unknown as UpdateController
          }
          countWorking={() => Promise.resolve(working)}
        />,
      );
      await press('Restart to update');

      const card = document.querySelector('[data-slot="update-ready"]');
      expect(card?.textContent).toContain(words);
      expect(relaunch).not.toHaveBeenCalled();

      await press('Later');
      expect(document.querySelector('[data-slot="update-ready"]')).toBeNull();
      expect(relaunch).not.toHaveBeenCalled();

      await press('Restart to update');
      await press('Restart now');
      expect(relaunch).toHaveBeenCalledTimes(1);
    },
  );
});
