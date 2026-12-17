import { describe, expect, it } from 'vitest';

import {
  fileKindOf,
  fileLinkOf,
  isPrefixedFileLink,
  needsContentProbe,
  opensInApp,
} from './file-link';

describe('fileLinkOf', () => {
  it('reads a bare absolute path as a link whose type decides', () => {
    expect(fileLinkOf('/repo/report.md')).toEqual({
      path: '/repo/report.md',
      intent: 'auto',
    });
  });

  it('reads the open: and reveal: prefixes as the agent choosing', () => {
    expect(fileLinkOf('open:/repo/run.log')).toEqual({
      path: '/repo/run.log',
      intent: 'open',
    });
    expect(fileLinkOf('reveal:/repo/demo.mp4')).toEqual({
      path: '/repo/demo.mp4',
      intent: 'reveal',
    });
  });

  it('decodes a path the markdown pipeline percent-encoded', () => {
    expect(fileLinkOf('open:/Users/me/Application%20Support/a.md')?.path).toBe(
      '/Users/me/Application Support/a.md',
    );
  });

  it('names no file for a web address, a relative path or a protocol-relative one', () => {
    expect(fileLinkOf('https://example.com/a.md')).toBeNull();
    expect(fileLinkOf('report.md')).toBeNull();
    expect(fileLinkOf('//host/a.md')).toBeNull();
    expect(fileLinkOf('open:report.md')).toBeNull();
    expect(fileLinkOf(undefined)).toBeNull();
  });
});

describe('isPrefixedFileLink', () => {
  it('keeps only the two prefixes before an absolute path', () => {
    expect(isPrefixedFileLink('open:/a.md')).toBe(true);
    expect(isPrefixedFileLink('reveal:/a')).toBe(true);
    expect(isPrefixedFileLink('javascript:alert(1)')).toBe(false);
    expect(isPrefixedFileLink('open:a.md')).toBe(false);
  });

  it('refuses a prefix before a host, which names no file', () => {
    expect(isPrefixedFileLink('open://evil.example/a')).toBe(false);
    expect(isPrefixedFileLink('reveal://host/share')).toBe(false);
    expect(fileLinkOf('open://evil.example/a')).toBeNull();
  });
});

describe('opensInApp — by type', () => {
  it.each([
    '/r/README.md',
    '/r/notes.txt',
    '/r/src/app.tsx',
    '/r/data.json',
    '/r/config.yaml',
    '/r/table.csv',
    '/r/server.log',
    '/r/change.diff',
    '/r/page.html',
    '/r/logo.svg',
    '/r/shot.png',
    '/r/Makefile',
    '/r/.env.local',
    '/r/output.weird',
  ])('opens %s in the app', (path) => {
    expect(opensInApp({ path, intent: 'auto' })).toBe(true);
  });

  it.each([
    '/r/demo.mp4',
    '/r/voice.m4a',
    '/r/build.zip',
    '/r/app.dmg',
    '/r/manual.pdf',
    '/r/db.sqlite',
    '/r/out/',
    '/r/node_modules',
  ])('shows %s in Finder', (path) => {
    expect(opensInApp({ path, intent: 'auto' })).toBe(false);
  });
});

describe('needsContentProbe — a name with no extension', () => {
  it.each([
    '/etc/shells',
    '/r/bin/foo',
    '/home/me/.ssh/id_rsa',
    '/r/node_modules',
  ])('reads %s before choosing', (path) => {
    expect(needsContentProbe({ path, intent: 'auto' })).toBe(true);
  });

  it.each(['/r/out/', '/r/Makefile', '/r/.env', '/r/a.md', '/r/a.qqq'])(
    'leaves %s to its name',
    (path) => {
      expect(needsContentProbe({ path, intent: 'auto' })).toBe(false);
    },
  );

  it('leaves a path the agent chose for to its prefix', () => {
    expect(needsContentProbe({ path: '/etc/shells', intent: 'open' })).toBe(
      false,
    );
    expect(needsContentProbe({ path: '/etc/shells', intent: 'reveal' })).toBe(
      false,
    );
  });
});

describe('opensInApp — the prefix the agent wrote wins over the type', () => {
  it('opens a video it was told to open, and reveals a text file it was told to reveal', () => {
    expect(opensInApp({ path: '/r/demo.mp4', intent: 'open' })).toBe(true);
    expect(opensInApp({ path: '/r/big.log', intent: 'reveal' })).toBe(false);
  });
});

describe('fileKindOf', () => {
  it('names the kind each icon is drawn for', () => {
    expect(fileKindOf('/r/a.md')).toBe('markdown');
    expect(fileKindOf('/r/a.ts')).toBe('code');
    expect(fileKindOf('/r/a.log')).toBe('text');
    expect(fileKindOf('/r/a.png')).toBe('image');
    expect(fileKindOf('/r/a.mov')).toBe('video');
    expect(fileKindOf('/r/a.wav')).toBe('audio');
    expect(fileKindOf('/r/a.tgz')).toBe('archive');
    expect(fileKindOf('/r/a.pdf')).toBe('binary');
    expect(fileKindOf('/r/folder/')).toBe('folder');
    expect(fileKindOf('/r/a.qqq')).toBe('unknown');
  });
});
