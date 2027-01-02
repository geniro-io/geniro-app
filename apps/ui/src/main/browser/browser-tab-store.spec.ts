import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BrowserTabStore,
  savedAddress,
  type SavedTabs,
} from './browser-tab-store';

const TABS: SavedTabs = {
  activeTabId: 't1',
  tabs: [
    {
      id: 't1',
      url: 'https://a.test/?key=1',
      title: 'A',
      name: null,
      color: null,
      userNamed: false,
      userColored: false,
      openedBy: null,
      ownCookiesLabel: null,
      pageWidth: null,
    },
  ],
};

describe('BrowserTabStore', () => {
  let root: string;
  let dir: string;
  let store: BrowserTabStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-browser-tab-store-'));
    dir = join(root, 'browser-tabs');
    store = new BrowserTabStore(dir);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('keeps addresses where no other user of the Mac can read them', async () => {
    await store.write('run-1', TABS);

    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, 'run-1.json'))).mode & 0o777).toBe(0o600);
    expect(await store.read('run-1')).toEqual(TABS);
  });

  it('keeps no user name or password of an address', () => {
    expect(savedAddress('https://ann:secret@a.test/x?y=1#z')).toBe(
      'https://a.test/x?y=1#z',
    );
    expect(savedAddress('file:///etc/passwd')).toBeNull();
  });

  it('takes nothing back that would open anything but a web page', async () => {
    await store.write('run-1', TABS);
    await writeFile(
      join(dir, 'run-1.json'),
      JSON.stringify(TABS).replace('https://a.test/?key=1', 'file:///etc/x'),
    );

    await expect(store.read('run-1')).rejects.toThrow();
  });

  it.each(['../settings', 'a/b', ''])(
    'touches no file outside its folder for the chat %j',
    async (runId) => {
      await store.write(runId, TABS);

      expect(await readdir(root)).toEqual([]);
      expect(await store.read(runId)).toBeNull();
    },
  );

  it('sweeps the tabs of chats that are gone and keeps the others', async () => {
    await store.write('gone', TABS);
    await store.write('here', TABS);

    await store.sweep(async (runId) => runId === 'here');

    expect(await readdir(dir)).toEqual(['here.json']);
  });
});
