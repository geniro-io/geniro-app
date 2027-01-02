// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { stubPhoneCamera } from '../__fixtures__/phone-camera';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import { runtime } from '../__tests__/remote-runtime';
import { PHONE_ATTACHMENT_BYTES } from '../chats/use-attachments';
import type { DaemonApis } from '../daemon-api';
import {
  resolveStagedImage,
  useDescriptionPaste,
  useStagedDescriptionPaste,
} from './use-description-paste';

vi.mock('../remote/remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let pasteField: HTMLTextAreaElement | null = null;

afterEach(() => {
  pasteField?.remove();
  pasteField = null;
  runtime.remote = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const openRoot = mountRoots();

/** A clipboard carrying one file, as a paste event's `clipboardData`. */
function clipboard(file: File | null): DataTransfer {
  return {
    files: file === null ? [] : [file],
    types: file === null ? [] : ['Files'],
  } as unknown as DataTransfer;
}

const png = (name = 'shot.png'): File =>
  new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });

/** A screenshot too heavy to send from a phone as it is. */
const heavyPng = (): File =>
  new File([new Uint8Array(PHONE_ATTACHMENT_BYTES + 1)], 'shot.png', {
    type: 'image/png',
  });

interface Harness {
  paste: (data: DataTransfer) => { defaultPrevented: boolean };
  state: () => { error: string | null; uploading: boolean };
}

function mount(
  tasksApi: DaemonApis['tasks'] | null,
  onFiles = vi.fn(),
): Harness {
  root = openRoot().root;
  let latest: ReturnType<typeof useDescriptionPaste> | null = null;
  function Probe(): null {
    latest = useDescriptionPaste({
      onFieldGone: () => undefined,
      taskId: 't1',
      tasksApi,
      onFiles,
    });
    return null;
  }
  act(() => {
    root!.render(<Probe />);
  });
  // A real, focusable element standing in for the field the paste landed on —
  // `document.activeElement` is what the fix reads back once the upload
  // lands. Appended AFTER the render: React's own mount into `container`
  // would otherwise carry it away.
  const field = document.createElement('textarea');
  document.body.appendChild(field);
  pasteField = field;
  return {
    paste: (data) => {
      field.focus();
      let prevented = false;
      const event = {
        clipboardData: data,
        currentTarget: field,
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as React.ClipboardEvent<HTMLTextAreaElement>;
      act(() => {
        latest!.onPaste(event);
      });
      return { defaultPrevented: prevented };
    },
    state: () => ({
      error: latest!.error,
      uploading: latest!.uploading,
    }),
  };
}

/**
 * Let a `FileReader` and the round trip behind it finish.
 *
 * The read is a TASK, not a microtask, so flushing promises is not enough —
 * a spec that only awaited `Promise.resolve()` asserted before the upload had
 * been asked for at all, and read as the hook doing nothing.
 */
/**
 * jsdom implements neither `DataTransfer` nor `document.execCommand`, so the
 * insertion has to be installed rather than spied on — `vi.spyOn` refuses a
 * property that does not exist.
 */
function stubExecCommand(returns: boolean): ReturnType<typeof vi.fn> {
  const exec = vi.fn(() => returns);
  document.execCommand = exec;
  return exec;
}

/** Bounded so a genuinely stuck chain FAILS rather than hanging the suite. */
const MAX_SETTLE_TURNS = 50;

/** One macrotask turn, with React's own work flushed around it. */
const turn = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
};

/**
 * Drain the paste chain.
 *
 * `readAsBase64` is a `FileReader`, and its `onload` is an EVENT rather than a
 * microtask, so the number of turns before the two promise hops behind it
 * resolve is NOT fixed. This was a pair of `setTimeout(0)`s, which is enough
 * almost always and not always: measured as one failure in six full-suite runs,
 * where a loaded parallel worker pushed the FileReader event past both timers
 * and left `error` still null at the assertion — a flake in the test's timing
 * assumption, not in the hook.
 *
 * Every caller passes the CONDITION it is waiting for and this polls until it
 * holds. Raising the fixed count instead would only have made the flake rarer,
 * which is the thing the no-flaky-tests rule calls retrying around the problem.
 */
const settle = async (done: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < MAX_SETTLE_TURNS; attempt += 1) {
    await turn();
    if (done()) {
      return;
    }
  }
  throw new Error(
    `the paste chain did not settle within ${MAX_SETTLE_TURNS} turns`,
  );
};

/**
 * Pasting a screenshot into a task description.
 *
 * REPORTED as "я всё ещё не могу вставлять файлы или изображения… Сейчас
 * ничего не происходит" — nothing was listening at all.
 */
describe('useDescriptionPaste', () => {
  it('swallows an image paste BEFORE the upload, not after', async () => {
    // The browser's default paste of an image file inserts its NAME, so a
    // `preventDefault` that waited for the round trip would leave
    // `shot.png` sitting in the description beside the reference.
    const addTaskAttachment = vi.fn(() => new Promise(() => {}));
    const api = { addTaskAttachment } as unknown as DaemonApis['tasks'];
    const harness = mount(api);

    const result = harness.paste(clipboard(png()));

    // Synchronous, and that is the whole assertion: the upload itself is a
    // round trip behind a `FileReader`, which is a TASK rather than a
    // microtask — so a `preventDefault` waiting on it would land a frame after
    // the browser had already pasted the name.
    expect(result.defaultPrevented).toBe(true);
    expect(addTaskAttachment).not.toHaveBeenCalled();
    // The chain deliberately never settles here (the api returns a promise that
    // never resolves), so the dispatched call is the condition to wait on.
    await settle(() => addTaskAttachment.mock.calls.length > 0);
    expect(addTaskAttachment).toHaveBeenCalledTimes(1);
  });

  it('sends a phone’s heavy screenshot shrunk', async () => {
    runtime.remote = true;
    stubPhoneCamera(3);
    const addTaskAttachment = vi.fn(() => new Promise(() => {}));
    const harness = mount({
      addTaskAttachment,
    } as unknown as DaemonApis['tasks']);

    harness.paste(clipboard(heavyPng()));
    await settle(() => addTaskAttachment.mock.calls.length > 0);

    expect(addTaskAttachment).toHaveBeenCalledWith({
      taskId: 't1',
      addTaskAttachmentDto: {
        mediaType: 'image/jpeg',
        data: btoa('\0\0\0'),
        name: 'shot.png',
      },
    });
  });

  it('writes a markdown reference to the PATH the daemon answered with', async () => {
    // A path and never an inline `data:` URL: the description is a brief an
    // AGENT works from, and an agent cannot open a base64 blob.
    const exec = stubExecCommand(true);
    const api = {
      addTaskAttachment: vi.fn().mockResolvedValue({
        path: '/u/task-attachments/t1/a.png',
        name: 'Pasted image',
      }),
    } as unknown as DaemonApis['tasks'];
    const harness = mount(api);

    harness.paste(clipboard(png()));
    await settle(() => !harness.state().uploading);

    expect(exec).toHaveBeenCalledWith(
      'insertText',
      false,
      '![Pasted image](/u/task-attachments/t1/a.png)',
    );
  });

  it('reports a refused upload in the daemon’s own words', async () => {
    const api = {
      addTaskAttachment: vi
        .fn()
        .mockRejectedValue(new Error('attachment exceeds the 5MB limit')),
    } as unknown as DaemonApis['tasks'];
    const harness = mount(api);

    harness.paste(clipboard(png()));
    await settle(() => !harness.state().uploading);

    expect(harness.state().error).toContain('5MB limit');
    expect(harness.state().uploading).toBe(false);
  });

  it('refuses to insert once focus has left the pasted field, reporting where the image landed instead', async () => {
    // The title `Input` is `autoFocus` and saves on blur, so a misdirected
    // insertion is not just a wrong link — it can be persisted as the title.
    const exec = stubExecCommand(true);
    const api = {
      addTaskAttachment: vi.fn().mockResolvedValue({
        path: '/u/task-attachments/t1/a.png',
        name: 'Pasted image',
      }),
    } as unknown as DaemonApis['tasks'];
    const harness = mount(api);

    const other = document.createElement('input');
    document.body.appendChild(other);

    harness.paste(clipboard(png()));
    // Focus moves away from the pasted-into field while the upload is still
    // in flight — the bytes are not back yet, so nothing has been written.
    other.focus();
    await settle(() => !harness.state().uploading);

    expect(exec).not.toHaveBeenCalled();
    expect(harness.state().error).toContain('/u/task-attachments/t1/a.png');
    other.remove();
  });

  it('says so when the file landed but the text did not', async () => {
    // The insertion can be REFUSED outright — the image is already on disk by
    // then, so silence would leave it unreachable. (The focus-loss route into
    // the same guard is pinned by its own sibling above.)
    stubExecCommand(false);
    const api = {
      addTaskAttachment: vi
        .fn()
        .mockResolvedValue({ path: '/u/a.png', name: 'x' }),
    } as unknown as DaemonApis['tasks'];
    const harness = mount(api);

    harness.paste(clipboard(png()));
    await settle(() => !harness.state().uploading);

    expect(harness.state().error).toContain('/u/a.png');
  });

  it('leaves a plain TEXT paste to the browser', () => {
    const api = {
      addTaskAttachment: vi.fn(),
    } as unknown as DaemonApis['tasks'];
    const harness = mount(api);

    expect(harness.paste(clipboard(null)).defaultPrevented).toBe(false);
    expect(api.addTaskAttachment).not.toHaveBeenCalled();
  });

  it('writes a NON-image file as its own path and gives it to the card, uploading nothing', () => {
    // That file already IS a path, and the agent reading the description can
    // open it — the composer's own rule.
    const exec = stubExecCommand(true);
    // The app's ONE preload double, typed as `GeniroApi` — a bare object cast
    // here would defeat exactly the check that keeps it honest.
    window.geniro = createPreloadStub({ filePath: () => '/docs/spec.pdf' });
    const api = {
      addTaskAttachment: vi.fn(),
    } as unknown as DaemonApis['tasks'];
    const onFiles = vi.fn();
    const harness = mount(api, onFiles);

    const pdf = new File([new Uint8Array([1])], 'spec.pdf', {
      type: 'application/pdf',
    });
    const result = harness.paste(clipboard(pdf));

    expect(result.defaultPrevented).toBe(true);
    expect(exec).toHaveBeenCalledWith('insertText', false, '/docs/spec.pdf');
    expect(onFiles).toHaveBeenCalledWith(['/docs/spec.pdf']);
    expect(api.addTaskAttachment).not.toHaveBeenCalled();
  });
});

describe('staged picture references', () => {
  // `staged-image:1` is a PREFIX of `staged-image:12`, which is the case every
  // match here has to get right: a match that stopped at the digits would
  // rewrite both pictures when one was saved.
  const text =
    'Before\n![Pasted image](staged-image:1)\nmiddle ![shot.png](staged-image:12) after';

  it('repoints ONE picture at its saved path and leaves the others staged', () => {
    const next = resolveStagedImage(
      text,
      'staged-image:1',
      '/u/task-attachments/t1/a.png',
    );

    expect(next).toContain('![Pasted image](/u/task-attachments/t1/a.png)');
    expect(next).toContain('![shot.png](staged-image:12)');
  });

  it('takes a picture that could not be saved out WHOLE, alt text and all', () => {
    expect(resolveStagedImage(text, 'staged-image:12', null)).toBe(
      'Before\n![Pasted image](staged-image:1)\nmiddle  after',
    );
  });
});

/**
 * Pasting a screenshot into a card that does not exist yet.
 *
 * REPORTED as "i cant add images to task when i just create task - only when
 * edit": the dialog took a file's path and nothing else.
 */
describe('useStagedDescriptionPaste', () => {
  const stagedFiles = vi.fn();

  it('gives a NON-image file to the card to be made, beside its path in the text', () => {
    stubExecCommand(true);
    window.geniro = createPreloadStub({ filePath: () => '/docs/spec.pdf' });

    mountStaged().paste(clipboard(new File(['x'], 'spec.pdf')));

    expect(stagedFiles).toHaveBeenCalledWith(['/docs/spec.pdf']);
  });

  function mountStaged(): {
    paste: (data: DataTransfer) => { defaultPrevented: boolean };
    state: () => ReturnType<typeof useStagedDescriptionPaste>;
  } {
    root = openRoot().root;
    let latest: ReturnType<typeof useStagedDescriptionPaste> | null = null;
    function Probe(): null {
      latest = useStagedDescriptionPaste(stagedFiles);
      return null;
    }
    act(() => {
      root!.render(<Probe />);
    });
    const field = document.createElement('textarea');
    document.body.appendChild(field);
    pasteField = field;
    return {
      paste: (data) => {
        field.focus();
        let prevented = false;
        const event = {
          clipboardData: data,
          currentTarget: field,
          preventDefault: () => {
            prevented = true;
          },
        } as unknown as React.ClipboardEvent<HTMLTextAreaElement>;
        act(() => {
          latest!.onPaste(event);
        });
        return { defaultPrevented: prevented };
      },
      state: () => latest!,
    };
  }

  it('writes the reference at the caret AT ONCE, and keeps the bytes for the create', async () => {
    // Nothing is uploaded — there is no card to upload to — so there is
    // nothing to wait for before the picture takes its place in the text.
    const exec = stubExecCommand(true);
    const harness = mountStaged();

    const result = harness.paste(clipboard(png()));

    expect(result.defaultPrevented).toBe(true);
    expect(exec).toHaveBeenCalledWith(
      'insertText',
      false,
      '![shot.png](staged-image:1)',
    );
    const [staged] = harness.state().staged;
    expect(staged).toMatchObject({
      ref: 'staged-image:1',
      name: 'shot.png',
    });
    // The three bytes of `png()`, base64.
    await expect(staged!.picture).resolves.toEqual({
      mediaType: 'image/png',
      data: 'AQID',
    });
  });

  it('keeps a phone’s heavy screenshot shrunk for the create', async () => {
    runtime.remote = true;
    stubPhoneCamera(3);
    stubExecCommand(true);
    const harness = mountStaged();

    harness.paste(clipboard(heavyPng()));

    await expect(harness.state().staged[0]!.picture).resolves.toEqual({
      mediaType: 'image/jpeg',
      data: btoa('\0\0\0'),
    });
  });

  it('stages nothing when the reference could not be written, and says so', () => {
    stubExecCommand(false);
    const harness = mountStaged();

    harness.paste(clipboard(png()));

    expect(harness.state().staged).toEqual([]);
    expect(harness.state().error).toContain('paste again');
  });

  it('never re-uses a number, even across a reset', async () => {
    // A reference left in the text from before a reset must not come to mean
    // a different picture.
    const exec = stubExecCommand(true);
    const harness = mountStaged();

    harness.paste(clipboard(png()));
    // Held before the reset drops it: every paste starts a `FileReader`, and a
    // read left running past the end of the test finishes after this file's
    // jsdom is torn down, where jsdom's own base64 step throws `Expected an
    // Uint8Array`. Vitest reports that as an unhandled error and fails the run
    // with every test green — which is how CI failed twice on this file.
    const dropped = harness.state().staged[0]!.picture;
    act(() => {
      harness.state().reset();
    });
    harness.paste(clipboard(png('again.png')));

    expect(harness.state().staged.map((image) => image.ref)).toEqual([
      'staged-image:2',
    ]);
    expect(exec).toHaveBeenLastCalledWith(
      'insertText',
      false,
      '![again.png](staged-image:2)',
    );
    await expect(dropped).resolves.toMatchObject({ data: 'AQID' });
    await expect(harness.state().staged[0]!.picture).resolves.toMatchObject({
      data: 'AQID',
    });
  });
});
