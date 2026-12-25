import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const RENDERER_ROOT = join(__dirname, '..');

/** Every phone form whose own actions row ends its body, and a button of that row. */
const FORMS: readonly (readonly [file: string, button: string])[] = [
  ['tasks/task-detail.tsx', 'Cancel'],
  ['scheduled/schedule-editor.tsx', 'Save'],
  ['tasks/run-task-dialog.tsx', 'Cancel'],
  ['chats/goals-list.tsx', 'Close goal'],
  ['chats/stage-action-dialog.tsx', 'Cancel'],
  ['chats/analyze-thread-dialog.tsx', 'Start analysis'],
  ['chats/plugin-file-dialog.tsx', 'Save'],
  ['chats/changes-review-dialog.tsx', 'Send review'],
  ['chats/review-comment-thread.tsx', 'Add to review'],
  ['components/mcp-add-dialog.tsx', 'Save'],
  ['components/mcp-client-id-dialog.tsx', 'Save and sign in'],
  ['components/mcp-plugin-list.tsx', 'Add'],
  ['components/memory-form.tsx', 'Cancel'],
  ['settings/mcp-add-server-sheet.tsx', 'Cancel'],
  ['settings/new-config-profile-dialog.tsx', 'Cancel'],
  ['settings/sharing.tsx', 'Add place'],
  ['tasks/label-instructions-dialog.tsx', 'Done'],
  ['tasks/new-project-dialog.tsx', 'Cancel'],
  ['teams/team-meta-dialog.tsx', 'Cancel'],
];

/** How far after the mark the row's button may stand in the source. */
const ROW_SPAN = 1200;

describe('the actions rows that dock above the on-screen keyboard', () => {
  it.each(FORMS)('marks the row of %s holding %s', (file, button) => {
    const source = readFileSync(join(RENDERER_ROOT, file), 'utf8');
    const at = source.indexOf('data-keyboard-actions');

    expect(at).toBeGreaterThan(-1);
    expect(source.slice(at, at + ROW_SPAN)).toMatch(
      new RegExp(`>\\s*${button}\\s*<`),
    );
  });
});
