import { randomUUID } from 'node:crypto';
import {
  fstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MAX_ATTACHMENT_BYTES } from '../../agents/chat.types';
import { TASK_UPLOAD_MAX_BYTES } from '../tasks.types';
import { TaskAttachmentService } from './task-attachment.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('TaskAttachmentService.open + copyOnto — a file an agent names', () => {
  let root: string;
  let source: string;
  let elsewhere: string;
  let service: TaskAttachmentService;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'geniro-task-copy-'));
    source = mkdtempSync(join(tmpdir(), 'geniro-agent-scratch-'));
    elsewhere = mkdtempSync(join(tmpdir(), 'geniro-not-allowed-'));
    service = new TaskAttachmentService(root);
  });

  afterAll(() => {
    for (const dir of [root, source, elsewhere]) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const codeOf = (path: string, roots = [source]): string | undefined => {
    try {
      service.release(service.open(path, roots));
    } catch (err) {
      return (err as { errorCode?: string }).errorCode;
    }
    return undefined;
  };

  it('COPIES any file under the card’s own directory, keeping its name', async () => {
    const spec = join(source, 'spec.md');
    const text = '# Spec\n' + 'x'.repeat(100_000);
    writeFileSync(spec, text);
    const taskId = randomUUID();

    const path = await service.copyOpened(taskId, service.open(spec, [source]));

    expect(path.startsWith(join(root, taskId))).toBe(true);
    expect(path.endsWith('/spec.md')).toBe(true);
    expect(service.stores(taskId, path)).toBe(true);
    expect(service.stores(randomUUID(), path)).toBe(false);
    // A copy, so the agent's scratch file being reaped costs the card nothing.
    rmSync(spec);
    expect(readFileSync(path, 'utf8')).toBe(text);
  });

  it('refuses a path outside the allowed folders, a relative one and a missing one', () => {
    const outside = join(elsewhere, 'secret.txt');
    writeFileSync(outside, 'x');

    expect(codeOf(outside)).toBe('FILE_OUTSIDE_ALLOWED_FOLDERS');
    expect(codeOf('shots/a.png')).toBe('FILE_PATH_NOT_ABSOLUTE');
    expect(codeOf(join(source, 'missing.png'))).toBe('FILE_NOT_FOUND');
  });

  it('names the reason in words an agent can act on', () => {
    const outside = join(elsewhere, 'plan.md');
    writeFileSync(outside, 'x');

    expect(() => service.open(outside, [source])).toThrow(
      `${outside} is outside the folders a card may draw files from`,
    );
  });

  it('refuses a LINK inside an allowed folder that points outside it', () => {
    const key = join(elsewhere, 'id_rsa');
    writeFileSync(key, 'PRIVATE KEY');
    const link = join(source, 'x.png');
    symlinkSync(key, link);

    expect(codeOf(link)).toBe('FILE_OUTSIDE_ALLOWED_FOLDERS');
  });

  it('removes a copy that fails part-way, reporting the real error and closing the file once', async () => {
    const taskId = randomUUID();
    // A directory opened for reading fails on the first read (EISDIR), after
    // the card's upload directory was made.
    const fd = openSync(source, 'r');

    await expect(
      service.copyOpened(taskId, { source, name: 'x.bin', fd, size: 1 }),
    ).rejects.toMatchObject({ code: 'EISDIR' });
    expect(readdirSync(join(root, taskId))).toEqual([]);
    expect(() => fstatSync(fd)).toThrow(/EBADF/);
  });

  it('closes the file when the card’s directory cannot be made', async () => {
    const blocked = join(source, 'not-a-dir');
    writeFileSync(blocked, 'x');
    const onFile = new TaskAttachmentService(blocked);
    const spec = join(source, 'ok.md');
    writeFileSync(spec, 'ok');
    const opened = onFile.open(spec, [source]);

    await expect(onFile.copyOpened(randomUUID(), opened)).rejects.toMatchObject(
      { code: 'ENOTDIR' },
    );
    expect(() => fstatSync(opened.fd)).toThrow(/EBADF/);
  });

  it('refuses a file past the per-file limit', () => {
    const big = join(source, 'big.bin');
    writeFileSync(big, '');
    truncateSync(big, TASK_UPLOAD_MAX_BYTES + 1);

    expect(codeOf(big)).toBe('FILE_TOO_LARGE');
  });
});

describe('TaskAttachmentService', () => {
  let root: string;
  let service: TaskAttachmentService;

  beforeAll(() => {
    // The constructor's own documented test seam — a real temp directory so
    // nothing here touches the userData dir `taskAttachmentsRoot()` would
    // otherwise resolve to.
    root = mkdtempSync(join(tmpdir(), 'geniro-task-attach-'));
    service = new TaskAttachmentService(root);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('refuses base64 that decodes to nothing', async () => {
    let code: string | undefined;
    try {
      await service.save(randomUUID(), 'image/png', '!!!!');
    } catch (err) {
      code = (err as { errorCode?: string }).errorCode;
    }
    expect(code).toBe('ATTACHMENT_EMPTY');
  });

  it('refuses an image past the size cap — the DECODED bytes, never the wire string', async () => {
    // base64 inflates by ~4/3, which is the whole reason this guard lives
    // here rather than as a bound on the zod string: a base64 payload can sit
    // comfortably under a byte cap on the WIRE and still decode to something
    // over MAX_ATTACHMENT_BYTES.
    const huge = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1).toString('base64');
    let code: string | undefined;
    try {
      await service.save(randomUUID(), 'image/png', huge);
    } catch (err) {
      code = (err as { errorCode?: string }).errorCode;
    }
    expect(code).toBe('ATTACHMENT_TOO_LARGE');
  });

  it('strips a `]` and `(` from the name so the alt text cannot close early', async () => {
    // LOAD-BEARING: the returned name is written straight into markdown as
    // `![name](path)`. An unstripped `]` closes the alt-text bracket early,
    // and everything after it — including the `(path)` that was meant to be
    // the link target — is read as plain text instead, so the injected image
    // reference silently stops being one.
    const saved = await service.save(
      randomUUID(),
      'image/png',
      PNG.toString('base64'),
      'a](b).png',
    );

    // The exact result, not merely the absence of `](` — that proxy still
    // passes with a stray `(` left in the name (`a]b(.png`), which reopens
    // the alt-text bracket the very next markdown reference closes.
    expect(saved.name).toBe('ab.png');
  });

  it('names an unnamed paste "Pasted image"', async () => {
    const saved = await service.save(
      randomUUID(),
      'image/png',
      PNG.toString('base64'),
    );

    expect(saved.name).toBe('Pasted image');
  });

  it('writes a real file under <root>/<taskId>/ whose bytes round-trip, and returns that absolute path', async () => {
    const taskId = randomUUID();

    const saved = await service.save(
      taskId,
      'image/png',
      PNG.toString('base64'),
      'shot.png',
    );

    expect(dirname(saved.path)).toBe(join(root, taskId));
    expect(readFileSync(saved.path).equals(PNG)).toBe(true);
  });
});

describe('TaskAttachmentService.store — a file uploaded from a phone', () => {
  let root: string;
  let service: TaskAttachmentService;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'geniro-task-upload-'));
    service = new TaskAttachmentService(root);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the bytes under the card, keeping the file’s own name', async () => {
    // A phone has no path on this machine to bind, so the upload is stored
    // where the card's pictures live and then bound like any picked file.
    const path = await service.store(
      'task-1',
      'notes.txt',
      Buffer.from('hello').toString('base64'),
    );

    expect(path.startsWith(join(root, 'task-1'))).toBe(true);
    expect(path.endsWith('/notes.txt')).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('hello');
  });

  it('cannot be named out of the card’s directory', async () => {
    const path = await service.store(
      'task-1',
      '../../escape.txt',
      Buffer.from('x').toString('base64'),
    );

    expect(dirname(dirname(path))).toBe(join(root, 'task-1'));
    expect(path.endsWith('/escape.txt')).toBe(true);
  });

  it('refuses nothing over a name with control characters or too many bytes', async () => {
    // A NUL made the write throw (a 500), and 200 multi-byte characters
    // overran the 255 BYTES a file name may hold.
    const nul = await service.store(
      'task-2',
      'a\u0000b.txt',
      Buffer.from('x').toString('base64'),
    );
    expect(nul.endsWith('/ab.txt')).toBe(true);

    const long = await service.store(
      'task-2',
      `${'я'.repeat(200)}.txt`,
      Buffer.from('x').toString('base64'),
    );
    const leaf = long.split('/').pop() ?? '';
    expect(Buffer.byteLength(leaf)).toBeLessThanOrEqual(255);
    expect(leaf.endsWith('.txt')).toBe(true);
  });
});
