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
import { ScheduleEditor } from './schedule-editor';
import { newDraft, type ScheduleDraft } from './schedule-model';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();

const BLANK = newDraft('p1', new Date('2026-01-01T08:00:00'));
const COPY = { ...BLANK, name: 'Nightly copy', prompt: 'Run the check' };

function open(initial: ScheduleDraft = BLANK): () => void {
  const onClose = vi.fn();
  mount(
    <ScheduleEditor
      title="New schedule"
      initial={initial}
      projects={[{ id: 'p1', name: 'Typing lab' }]}
      teams={[]}
      agents={[]}
      cliDetections={null}
      settings={{ apis: null, recentConfigDirs: {}, configProfiles: [] }}
      onSave={() => Promise.resolve()}
      onClose={onClose}
    />,
  );
  return onClose;
}

describe.each(DIALOG_EXITS)(
  'New schedule — leaving through $exit',
  ({ leave }) => {
    it.each(['#schedule-name', '#schedule-prompt'])(
      'asks before it drops what was typed into %s, keeps it and closes on Leave',
      (selector) => {
        const onClose = open();
        typeInto(selector, 'Half a thought');

        leave();
        expect(leaveAsked()).toBe(true);
        pressButton('Keep editing');
        expect(onClose).not.toHaveBeenCalled();
        expect(fieldValue(selector)).toBe('Half a thought');

        leave();
        pressButton('Leave');
        expect(onClose).toHaveBeenCalledTimes(1);
      },
    );

    it('closes at once over a copy left as it was offered', () => {
      const onClose = open(COPY);

      leave();

      expect(leaveAsked()).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks over a copy whose name was rewritten', () => {
      const onClose = open(COPY);
      typeInto('#schedule-name', 'Weekly');

      leave();

      expect(leaveAsked()).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
    });
  },
);

it('drops a typed schedule on Cancel without asking', () => {
  const onClose = open();
  typeInto('#schedule-name', 'Nightly');

  pressButton('Cancel');

  expect(leaveAsked()).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
});
