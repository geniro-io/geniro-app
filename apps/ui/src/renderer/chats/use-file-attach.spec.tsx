// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { ImageCodec } from './normalize-image';
import {
  MAX_ATTACHMENT_BYTES,
  type StagedAttachment,
  useAttachments,
} from './use-attachments';
import {
  appendPaths,
  CHAT_UPLOAD_MAX_BYTES,
  type FileAttachTarget,
  useFileAttach,
} from './use-file-attach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

describe('appendPaths', () => {
  it('puts each path on its own line after the text', () => {
    expect(appendPaths('look at these', ['/a b/x.pdf', '/c.zip'])).toBe(
      'look at these\n/a b/x.pdf\n/c.zip',
    );
  });
});

const file = (name: string, type: string, size = 4): File => {
  const blob = new File(['x'.repeat(Math.min(size, 16))], name, { type });
  // jsdom sizes a File from its parts; an oversize one is stated rather than
  // allocated.
  Object.defineProperty(blob, 'size', { value: size });
  return blob;
};

interface Harness {
  attach: (files: File[]) => void;
  uploading: () => boolean;
  error: () => string | null;
}

function mount(target: FileAttachTarget): Harness {
  let latest: ReturnType<typeof useFileAttach> | null = null;
  function Probe(): null {
    latest = useFileAttach(target);
    return null;
  }
  root = openRoot().root;
  act(() => {
    root!.render(<Probe />);
  });
  return {
    attach: (files) => {
      act(() => {
        latest!.attach(files);
      });
    },
    uploading: () => latest!.uploading,
    error: () => latest!.error,
  };
}

/** A target whose every seam records, on the Mac unless `remote` says not. */
function targetOf(
  overrides: Partial<FileAttachTarget> = {},
): FileAttachTarget & {
  delivered: { owner: string; paths: readonly string[] }[];
  staged: File[];
} {
  const delivered: { owner: string; paths: readonly string[] }[] = [];
  const staged: File[] = [];
  return {
    delivered,
    staged,
    remote: () => false,
    // Stages PNGs, hands back the rest — the shape `addFiles` answers in.
    stageImages: (files) => {
      staged.push(...files.filter((f) => f.type === 'image/png'));
      return files.filter((f) => f.type !== 'image/png');
    },
    resolvePath: (f) => `/Users/me/${f.name}`,
    upload: () => Promise.reject(new Error('not on the Mac')),
    currentOwner: () => 'run-1',
    deliver: (owner, paths) => delivered.push({ owner, paths }),
    ...overrides,
  };
}

describe('useFileAttach', () => {
  it('stages an image and writes every other file’s path on the Mac', () => {
    const target = targetOf();
    const harness = mount(target);

    harness.attach([
      file('shot.png', 'image/png'),
      file('spec.pdf', 'application/pdf'),
      file('bundle.zip', 'application/zip'),
    ]);

    expect(target.staged.map((f) => f.name)).toEqual(['shot.png']);
    expect(target.delivered).toEqual([
      {
        owner: 'run-1',
        paths: ['/Users/me/spec.pdf', '/Users/me/bundle.zip'],
      },
    ]);
  });

  it('delivers nothing when every pick was an image', () => {
    const target = targetOf();
    mount(target).attach([file('shot.png', 'image/png')]);

    expect(target.delivered).toEqual([]);
  });

  it('uploads on a phone and writes the stored copy’s path', async () => {
    const upload = vi.fn((f: File) =>
      Promise.resolve(`/Mac/chat-uploads/u/${f.name}`),
    );
    const target = targetOf({ remote: () => true, upload });
    const harness = mount(target);

    harness.attach([file('notes.txt', 'text/plain')]);
    expect(harness.uploading()).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });

    expect(upload).toHaveBeenCalledTimes(1);
    expect(target.delivered).toEqual([
      { owner: 'run-1', paths: ['/Mac/chat-uploads/u/notes.txt'] },
    ]);
    expect(harness.uploading()).toBe(false);
  });

  it('delivers to the draft the file was picked FOR, after a thread switch', async () => {
    let owner = 'run-1';
    let finish: (path: string) => void = () => {};
    const target = targetOf({
      remote: () => true,
      currentOwner: () => owner,
      upload: () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    });
    const harness = mount(target);

    harness.attach([file('a.txt', 'text/plain')]);
    owner = 'run-2';
    await act(async () => {
      finish('/Mac/a.txt');
      await Promise.resolve();
    });

    expect(target.delivered).toEqual([
      { owner: 'run-1', paths: ['/Mac/a.txt'] },
    ]);
  });

  it('refuses an oversize file on a phone before sending its bytes', () => {
    const upload = vi.fn(() => Promise.resolve('/x'));
    const target = targetOf({ remote: () => true, upload });
    const harness = mount(target);

    harness.attach([
      file('huge.mov', 'video/quicktime', CHAT_UPLOAD_MAX_BYTES + 1),
    ]);

    expect(upload).not.toHaveBeenCalled();
    expect(harness.error()).toMatch(/huge\.mov is larger than 25MB/);
  });

  it('says so when an upload fails, and stops holding Send', async () => {
    const target = targetOf({
      remote: () => true,
      upload: () => Promise.reject(new Error('daemon said no')),
    });
    const harness = mount(target);

    harness.attach([file('a.txt', 'text/plain')]);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(harness.error()).toBe('could not upload a.txt: daemon said no');
    expect(harness.uploading()).toBe(false);
    expect(target.delivered).toEqual([]);
  });
});

describe('useFileAttach — pictures picked for a composer', () => {
  const HEAVY = MAX_ATTACHMENT_BYTES + 1;
  const opens: ImageCodec = {
    decode: () =>
      Promise.resolve({
        width: 1320,
        height: 2868,
        source: 'bitmap',
        close: () => {},
      }),
    encode: (_image, _width, _height, mediaType) =>
      Promise.resolve(new Blob(['shrunk'], { type: mediaType })),
  };
  const opensNothing: ImageCodec = {
    decode: () => Promise.reject(new Error('not decodable')),
    encode: () => Promise.reject(new Error('unreachable')),
  };

  /** Waits for `check`, letting React draw what landed before each try. */
  const drawn = (check: () => void): Promise<void> =>
    vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      check();
    });

  function mountComposer(
    codec: ImageCodec,
    overrides: Partial<FileAttachTarget>,
  ): {
    pick: (files: File[]) => void;
    staged: () => StagedAttachment[];
    error: () => string | null;
    busy: () => boolean;
    delivered: { owner: string; paths: readonly string[] }[];
  } {
    const target = targetOf(overrides);
    let stage!: ReturnType<typeof useAttachments>;
    let clip!: ReturnType<typeof useFileAttach>;
    function Probe(): null {
      stage = useAttachments(codec);
      clip = useFileAttach({ ...target, stageImages: stage.addFiles });
      return null;
    }
    root = openRoot().root;
    act(() => root!.render(<Probe />));
    return {
      pick: (files) => act(() => clip.attach(files)),
      staged: () => stage.attachments,
      error: () => stage.error ?? clip.error,
      busy: () => stage.reading || clip.uploading,
      delivered: target.delivered,
    };
  }

  it('attaches a heavy screenshot and an iPhone photo as pictures on a phone', async () => {
    const upload = vi.fn(() => Promise.reject(new Error('unreachable')));
    const composer = mountComposer(opens, { remote: () => true, upload });

    composer.pick([
      file('IMG_7910.png', 'image/png', HEAVY),
      file('IMG_7911.heic', 'image/heic'),
    ]);
    expect(composer.busy()).toBe(true);
    await drawn(() => expect(composer.busy()).toBe(false));

    expect(composer.staged().map((a) => [a.name, a.mediaType, a.data])).toEqual(
      [
        ['IMG_7910.png', 'image/png', btoa('shrunk')],
        ['IMG_7911.heic', 'image/png', btoa('shrunk')],
      ],
    );
    expect(upload).not.toHaveBeenCalled();
    expect(composer.delivered).toEqual([]);
    expect(composer.error()).toBeNull();
  });

  it('uploads what a phone cannot open, in the order picked, into the draft it was picked for', async () => {
    let owner = 'run-1';
    const composer = mountComposer(opensNothing, {
      remote: () => true,
      currentOwner: () => owner,
      upload: (f) => Promise.resolve(`/Mac/${f.name}`),
    });

    composer.pick([
      file('IMG_7911.heic', 'image/heic'),
      file('notes.txt', 'text/plain'),
      file('broken.png', 'image/png'),
      file('moving.gif', 'image/gif', HEAVY),
      file('broken-heavy.png', 'image/png', HEAVY),
    ]);
    owner = 'run-2';
    await drawn(() => expect(composer.delivered).toHaveLength(5));

    expect(composer.delivered).toEqual([
      { owner: 'run-1', paths: ['/Mac/IMG_7911.heic'] },
      { owner: 'run-1', paths: ['/Mac/notes.txt'] },
      { owner: 'run-1', paths: ['/Mac/broken.png'] },
      { owner: 'run-1', paths: ['/Mac/moving.gif'] },
      { owner: 'run-1', paths: ['/Mac/broken-heavy.png'] },
    ]);
    expect(composer.staged()).toEqual([]);
    expect(composer.error()).toBeNull();
  });

  it('attaches a light picture as it is on a phone that opens but cannot redraw it', async () => {
    const composer = mountComposer(
      { ...opens, encode: () => Promise.reject(new Error('no canvas')) },
      { remote: () => true },
    );

    composer.pick([file('shot.png', 'image/png')]);
    await drawn(() => expect(composer.busy()).toBe(false));

    expect(composer.staged().map((a) => a.name)).toEqual(['shot.png']);
    expect(composer.delivered).toEqual([]);
  });

  it('writes the path of a heavy picture on the Mac, where the file is', () => {
    const composer = mountComposer(opens, {});

    composer.pick([
      file('shot.png', 'image/png', HEAVY),
      file('photo.heic', 'image/heic'),
    ]);

    expect(composer.delivered).toEqual([
      { owner: 'run-1', paths: ['/Users/me/shot.png', '/Users/me/photo.heic'] },
    ]);
    expect(composer.busy()).toBe(false);
  });
});
