import { describe, expect, it, vi } from 'vitest';

import { runtime } from '../__tests__/remote-runtime';
import {
  DIRECTORY_BROWSE,
  directoryMenuGroups,
  FOLDER_NEEDED_SOURCE,
  folderName,
  folderNeededSentence,
  folderNeededStrip,
  shortenPath,
} from './directory-select';

vi.mock('../remote/remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);

const menuGroups = (remote: boolean) => {
  runtime.remote = remote;
  return directoryMenuGroups({
    value: null,
    recents: ['/Users/me/proj'],
    browseLabel: 'Choose folder…',
    icon: null,
  });
};

const browseRow = (remote: boolean) =>
  menuGroups(remote)
    .flatMap((group) => group.items)
    .find((item) => item.value === DIRECTORY_BROWSE)!;

describe('folderName', () => {
  it('takes the trailing segment', () => {
    expect(folderName('/Users/me/Projects/geniro-app')).toBe('geniro-app');
  });
});

describe('shortenPath', () => {
  it('elides the HEAD of a long path, never the tail', () => {
    // The tail is the only identifying part; a right-truncated
    // "/var/folders/rr/dcr7_c0x1037…" names nothing.
    expect(shortenPath('/var/folders/rr/dcr7_c0x1037/T/wf-demo')).toBe(
      '…/dcr7_c0x1037/T/wf-demo',
    );
  });

  it('keeps enough tail to tell two checkouts of one repo apart', () => {
    const a = shortenPath('/Users/me/work/alpha/geniro-app');
    const b = shortenPath('/Users/me/work/beta/geniro-app');
    expect(a).not.toBe(b);
  });

  it('takes a caller’s own tail length, and still MARKS the elision', () => {
    // The context panel asks for two, because three CLAUDE.md rows are told
    // apart by their parent alone. The copy it used to keep returned
    // `project/CLAUDE.md` with no marker, so a shortened path was
    // indistinguishable from a genuinely short one — that leading `…` is the
    // half the merge is for.
    expect(shortenPath('/Users/me/project/CLAUDE.md', 2)).toBe(
      '…/project/CLAUDE.md',
    );
  });
});

describe('directoryMenuGroups on a phone', () => {
  it('keeps the browse row but greys it, saying where the dialog is', () => {
    expect(browseRow(true)).toMatchObject({
      disabled: true,
      hint: 'On your Mac',
      action: true,
    });
  });

  it('still lists the recents on a phone, since they are what it can pick', () => {
    const groups = menuGroups(true);

    expect(groups[0]!.items.map((item) => item.value)).toEqual([
      '/Users/me/proj',
    ]);
  });
});

describe('folderNeededSentence', () => {
  it('asks for a folder, naming the chat or the run', () => {
    expect(folderNeededSentence('chat', 'dialog')).toBe(
      'Choose a folder for this chat first.',
    );
    expect(folderNeededSentence('run', 'dialog')).toBe(
      'Choose a folder for this run first.',
    );
  });

  it('names only the Mac when a phone has no recent folder to pick', () => {
    expect(folderNeededSentence('chat', 'mac')).toBe(
      'Choose a folder for this chat on your Mac first.',
    );
    expect(folderNeededSentence('run', 'mac')).not.toContain('recent');
  });
});

describe('folderNeededStrip', () => {
  it('carries the sentence and the source that choosing a folder clears', () => {
    expect(folderNeededStrip('chat', 'mac')).toEqual({
      message: 'Choose a folder for this chat on your Mac first.',
      detail: null,
      reason: 'Choose a folder for this chat on your Mac first.',
      source: FOLDER_NEEDED_SOURCE,
    });
  });
});
