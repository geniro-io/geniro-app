import { describe, expect, it, vi } from 'vitest';

import type * as remoteRemoteSessionModule from '../remote/remote-session';
import {
  DIRECTORY_BROWSE,
  directoryMenuGroups,
  FOLDER_NEEDED_SOURCE,
  folderName,
  folderNeededSentence,
  folderNeededStrip,
  shortenPath,
} from './directory-select';

const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteRemoteSessionModule>()),
  isRemoteRuntime: () => runtime.remote,
}));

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

  it('ignores a trailing slash', () => {
    expect(folderName('/Users/me/Projects/geniro-app/')).toBe('geniro-app');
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

  it('leaves a short path whole', () => {
    expect(shortenPath('/Users/me/proj')).toBe('/Users/me/proj');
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

  it('leaves a path already within the caller’s length whole', () => {
    // Both sides of the `<=`, and with a path the DEFAULT would treat
    // differently: `/proj/CLAUDE.md` is 2 segments, so it comes back whole
    // under `segments = 2` and under the default 3 alike — an argument the
    // function ignored entirely would pass on it.
    expect(shortenPath('/proj/CLAUDE.md', 2)).toBe('/proj/CLAUDE.md');
    expect(shortenPath('/a/proj/CLAUDE.md', 2)).toBe('…/proj/CLAUDE.md');
    expect(shortenPath('/a/proj/CLAUDE.md')).toBe('/a/proj/CLAUDE.md');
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

  it('leaves the browse row live on the Mac', () => {
    const row = browseRow(false);
    expect(row.disabled).toBeUndefined();
    expect(row.hint).toBeUndefined();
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

  it('names the recents and the Mac where the dialog cannot open', () => {
    expect(folderNeededSentence('chat', 'recents')).toBe(
      'Choose a folder for this chat first: pick a recent one under “in …”, or choose it on your Mac.',
    );
    expect(folderNeededSentence('run', 'recents')).toContain('this run first');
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
