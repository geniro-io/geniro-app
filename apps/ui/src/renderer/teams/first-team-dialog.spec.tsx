// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import {
  DIALOG_EXITS,
  fieldValue,
  leaveAsked,
  pressButton,
  typeInto,
} from '../__tests__/dialog-exits';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { FirstTeamDialog } from './first-team-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();

function open(brief = ''): () => void {
  const onClose = vi.fn();
  mount(
    <FirstTeamDialog
      brief={brief}
      onStart={() => Promise.resolve()}
      onClose={onClose}
    />,
  );
  return onClose;
}

describe.each(DIALOG_EXITS)(
  'FirstTeamDialog — leaving through $exit',
  ({ leave }) => {
    it('asks before it drops a typed job, keeps it and closes on Leave', () => {
      const onClose = open();
      typeInto('#first-team-brief', 'Fix small bugs');

      leave();
      expect(leaveAsked()).toBe(true);
      pressButton('Keep editing');
      expect(onClose).not.toHaveBeenCalled();
      expect(fieldValue('#first-team-brief')).toBe('Fix small bugs');

      leave();
      pressButton('Leave');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes at once over the job it was opened with', () => {
      const onClose = open('Fix small bugs');

      leave();

      expect(leaveAsked()).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  },
);

it('drops a typed job on Cancel without asking', () => {
  const onClose = open();
  typeInto('#first-team-brief', 'Fix small bugs');

  pressButton('Cancel');

  expect(leaveAsked()).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
});
