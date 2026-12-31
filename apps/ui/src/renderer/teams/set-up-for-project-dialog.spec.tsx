// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import {
  DIALOG_EXITS,
  fieldValue,
  lastInputWasPointer,
  leaveAsked,
  pressButton,
  typeInto,
} from '../__tests__/dialog-exits';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { SetUpForProjectDialog } from './team-based';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();

function open(): () => void {
  const onClose = vi.fn();
  lastInputWasPointer();
  mount(
    <SetUpForProjectDialog
      open
      baseName="Dev Team"
      projects={[
        {
          id: 'p1',
          name: 'acme-web',
          folder: '/repos/acme-web',
          teamSlug: null,
          agentId: null,
        },
      ]}
      everyProject={false}
      setUps={[]}
      read="ready"
      onRetry={() => {}}
      busy={false}
      error={null}
      onClose={onClose}
      onCreate={() => {}}
    />,
  );
  return onClose;
}

describe.each(DIALOG_EXITS)(
  'SetUpForProjectDialog — leaving through $exit',
  ({ leave }) => {
    it('asks before it drops a typed name, keeps it and closes on Leave', () => {
      const onClose = open();
      typeInto('#set-up-name', 'Payments crew');

      leave();
      expect(leaveAsked()).toBe(true);
      pressButton('Keep editing');
      expect(onClose).not.toHaveBeenCalled();
      expect(fieldValue('#set-up-name')).toBe('Payments crew');

      leave();
      pressButton('Leave');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes at once over the name it offered itself', () => {
      const onClose = open();
      expect(fieldValue('#set-up-name')).toBe('Dev Team · acme-web');

      leave();

      expect(leaveAsked()).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  },
);

it('drops a typed name on Cancel without asking', () => {
  const onClose = open();
  typeInto('#set-up-name', 'Payments crew');

  pressButton('Cancel');

  expect(leaveAsked()).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
});
