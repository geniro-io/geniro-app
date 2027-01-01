import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';
import {
  BadRequestException,
  BaseException,
  NotFoundException,
} from '@packages/common';

import { megabytes } from '../../agents/utils/artifact-image-policy';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import {
  type CardCopyOutcome,
  type CardCopyRefusal,
  TASK_FILES_MAX,
  TASK_STORED_BYTES_MAX,
  type TaskFileWire,
  type TaskWire,
} from '../tasks.types';
import { cardTextShows, parseTaskFiles } from '../utils/task-files';
import { TaskAttachmentService } from './task-attachment.service';
import { TasksService } from './tasks.service';

/**
 * The files a user binds to a card — an archive, a spreadsheet, a spec.
 *
 * A file the user picks is REFERENCED where it is — the trade is argued at
 * `TaskFileSchema` — while what an agent names or a phone uploads is copied
 * under the card ({@link TaskFilesService.copyOnto}, {@link TaskFilesService.upload}).
 * Two consequences of the reference live here. The file must EXIST when it is attached, checked the way every other
 * user-supplied path in this daemon is (a card that names a file nobody can
 * open would be discovered by the agent, minutes later, one process away). And
 * DETACHING removes the reference and never a file of the user's — only one
 * geniro itself stored under the card (see {@link TaskFilesService.detach}).
 *
 * The list is bounded, and so are the bytes geniro stores under one card.
 */
@Injectable()
export class TaskFilesService {
  private readonly uploading = new KeyedChain();

  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly tasks: TasksService,
    /** Only the upload path needs it; specs that exercise the rest omit it. */
    @Optional() private readonly uploads?: TaskAttachmentService,
  ) {}

  /**
   * Store UPLOADED bytes under the card, then bind them as any picked file is —
   * the one way a device with no path on this machine can attach a file. See
   * `TaskAttachmentService.store`.
   *
   * Nothing written here may outlive a refusal: the bytes are geniro's own
   * copy, reachable from nowhere but the card's list, so a stored file the
   * bind then refuses would sit on disk for good — up to
   * `TASK_UPLOAD_MAX_BYTES` a time. So the cap is checked BEFORE the write
   * (the ordinary refusal costs no disk at all), and a bind that fails anyway
   * — two uploads racing for the last slot — deletes what was stored.
   *
   * A file the card already stores under that name, byte for byte, is answered
   * with the card as it stands, as {@link bind} answers a path it holds: an
   * upload whose answer was lost is picked again.
   */
  upload(taskId: string, name: string, base64: string): Promise<TaskWire> {
    return this.uploading.run(taskId, () =>
      this.uploadOne(taskId, name, base64),
    );
  }

  private async uploadOne(
    taskId: string,
    name: string,
    base64: string,
  ): Promise<TaskWire> {
    const store = this.requireStore();
    // The card must EXIST before anything is written, or a path could be
    // minted under any id a caller invented and nothing would ever collect it.
    const card = await this.tasks.get(taskId);
    if (
      (await store.sameUpload(taskId, name, base64, card.attachments)) !== null
    ) {
      return card;
    }
    if (card.attachments.length >= TASK_FILES_MAX) {
      throw tooManyAttachments();
    }
    const path = await store.store(taskId, name, base64);
    try {
      return await this.attach(taskId, path);
    } catch (error) {
      await store.discard(taskId, path).catch(() => false);
      throw error;
    }
  }

  /** Bind one file that is already on disk, and answer with the whole card. */
  async attach(taskId: string, path: string): Promise<TaskWire> {
    // `describe` stats the file, so it runs OUTSIDE the transaction: a refusal
    // for a path nobody can open should not have opened one.
    await this.bind(taskId, await describe(path));
    return this.tasks.get(taskId);
  }

  /**
   * COPY each local file an agent named onto the card — its board tools'
   * `files`, and the screenshots its report shows — and say what became of
   * every one: the card path it is shown by, or why it was refused.
   *
   * A path that already IS one of the card's files is kept as it is, and a file
   * with the same name and the same bytes as a copy already stored here reuses
   * that copy: every `report` sends its screenshots again, and an agent
   * re-sends a brief it already attached. Nothing a refusal stops is left on
   * disk — a copy the bind then refuses is deleted again.
   */
  async copyOnto(
    taskId: string,
    sources: readonly string[],
    allowedRoots: readonly string[],
    names: ReadonlyMap<string, string> = new Map(),
  ): Promise<CardCopyOutcome> {
    const copied = new Map<string, string>();
    const refused: CardCopyRefusal[] = [];
    for (const source of sources) {
      if (copied.has(source)) {
        continue;
      }
      try {
        copied.set(
          source,
          await this.copyOne(taskId, source, allowedRoots, names.get(source)),
        );
      } catch (error) {
        if (!(error instanceof BaseException) && !isFileSystemError(error)) {
          throw error;
        }
        refused.push({
          path: source,
          reason: error.message,
          code: error instanceof BaseException ? error.errorCode : null,
        });
      }
    }
    return { copied, refused };
  }

  private async copyOne(
    taskId: string,
    source: string,
    allowedRoots: readonly string[],
    shownAs: string | undefined,
  ): Promise<string> {
    const store = this.requireStore();
    const held = (await this.tasks.get(taskId)).attachments;
    if (held.some((row) => row.path === source)) {
      return source;
    }
    const opened = store.open(source, allowedRoots);
    const name = shownAs ?? opened.name;
    try {
      const reused = await store.sameCopy(
        taskId,
        opened,
        held.filter((row) => row.name === name && row.bytes === opened.size),
      );
      if (reused !== null) {
        store.release(opened);
        return reused;
      }
      refuseOverCaps(held, opened.size, (path) => store.stores(taskId, path));
    } catch (error) {
      store.release(opened);
      throw error;
    }
    const path = await store.copyOpened(taskId, opened);
    try {
      await this.bind(taskId, {
        id: randomUUID(),
        name,
        path,
        bytes: opened.size,
      });
    } catch (error) {
      await store.discard(taskId, path).catch(() => false);
      throw error;
    }
    return path;
  }

  private async bind(taskId: string, file: TaskFileWire): Promise<void> {
    const em = this.em.fork();
    // The list is read INSIDE the write, because it is one JSON column and
    // every attach is a read-modify-write of the whole of it. Each request runs
    // on its own fork, so two attaches that read before either wrote both
    // serialize their own copy and the second silently discards the first —
    // a lost attachment rather than a breached cap, since last-writer-wins
    // cannot produce a longer list than the writer held.
    await em.transactional(async (tx) => {
      const task = await this.require(taskId, tx);
      const held = parseTaskFiles(task.attachments);
      // The SAME file twice is the ordinary double-press rather than an error,
      // and answering with the card as it stands is what a client redraws from.
      if (held.some((row) => row.path === file.path)) {
        return;
      }
      const stored = (path: string) =>
        this.uploads?.stores(taskId, path) === true;
      refuseOverCaps(held, stored(file.path) ? (file.bytes ?? 0) : 0, stored);
      task.attachments = JSON.stringify([...held, file]);
    });
  }

  private requireStore(): TaskAttachmentService {
    if (this.uploads === undefined) {
      throw new BadRequestException(
        'UPLOAD_UNAVAILABLE',
        'this daemon cannot store files under a card',
      );
    }
    return this.uploads;
  }

  /**
   * Drop one reference. A user's own file is untouched — geniro did not put it
   * there, and a detach that deleted a user's own archive would be
   * unforgivable.
   *
   * A file geniro STORED under this card — an upload from a phone, an agent's
   * screenshot copied off its report — is the opposite case: nothing else
   * reaches it once its row is gone, and leaving it meant every detached
   * upload stayed on disk until the whole card was deleted. So those are
   * deleted with the reference, which `TaskAttachmentService.discard` bounds by
   * path to this card's own directory. Unless the card's description or report
   * still SHOWS the file: `update_task` points the report at the copy it keeps
   * here, and removing the copy would break that picture.
   */
  async detach(taskId: string, attachmentId: string): Promise<TaskWire> {
    const em = this.em.fork();
    const task = await this.require(taskId, em);
    const held = parseTaskFiles(task.attachments);
    const dropped = held.find((row) => row.id === attachmentId);
    if (dropped !== undefined) {
      task.attachments = JSON.stringify(
        held.filter((row) => row.id !== attachmentId),
      );
      await em.flush();
      const shown = cardTextShows(task, dropped.path);
      if (!shown) {
        await this.uploads?.discard(taskId, dropped.path).catch(() => false);
      }
    }
    return this.tasks.get(taskId);
  }

  private async require(taskId: string, em: EntityManager): Promise<Task> {
    const task = await this.taskDao.getById(taskId, em);
    if (!task) {
      throw new NotFoundException(
        'TASK_NOT_FOUND',
        `no task with id ${taskId}`,
      );
    }
    return task;
  }
}

/** A failure the file system reported (ENOSPC, EIO, …), which refuses that one file rather than the call. */
function isFileSystemError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    typeof (error as NodeJS.ErrnoException).code === 'string' &&
    typeof (error as NodeJS.ErrnoException).syscall === 'string'
  );
}

/** The refusal for a card whose file list is full — one wording, every check. */
function tooManyAttachments(): BadRequestException {
  return new BadRequestException(
    'TOO_MANY_ATTACHMENTS',
    `the card already carries ${TASK_FILES_MAX} files, the most one card may`,
  );
}

/**
 * Refuse one more file on a card that holds `held`: past the file count, or —
 * for `storedBytes` geniro would store under it — past what a card may hold.
 */
function refuseOverCaps(
  held: readonly TaskFileWire[],
  storedBytes: number,
  stored: (path: string) => boolean,
): void {
  if (held.length >= TASK_FILES_MAX) {
    throw tooManyAttachments();
  }
  const holding = held
    .filter((row) => stored(row.path))
    .reduce((sum, row) => sum + (row.bytes ?? 0), 0);
  if (holding + storedBytes > TASK_STORED_BYTES_MAX) {
    throw new BadRequestException(
      'TASK_STORAGE_FULL',
      `the card already stores ${megabytes(holding)} MB of copied files, and this ${megabytes(storedBytes)} MB would pass the ${megabytes(TASK_STORED_BYTES_MAX)} MB one card may hold`,
    );
  }
}

/**
 * Read a path into a row, refusing what cannot be attached.
 *
 * A DIRECTORY is refused rather than accepted as a path an agent could walk:
 * the control that produces these is a file picker, and a folder arriving here
 * means something else went wrong.
 */
async function describe(raw: string): Promise<TaskFileWire> {
  const path = raw.trim();
  if (path === '' || !isAbsolute(path)) {
    throw new BadRequestException(
      'ATTACHMENT_PATH_INVALID',
      `${raw} is not an absolute path`,
    );
  }
  let found;
  try {
    found = await stat(path);
  } catch {
    // The read IS the existence check, so its failure is the answer — and it
    // is the only statement inside the `try`, which is what keeps the refusal
    // below from being caught here and re-thrown as "no file at".
    throw new BadRequestException('ATTACHMENT_NOT_FOUND', `no file at ${path}`);
  }
  if (!found.isFile()) {
    throw new BadRequestException(
      'ATTACHMENT_NOT_A_FILE',
      `${path} is not a file`,
    );
  }
  return { id: randomUUID(), name: basename(path), path, bytes: found.size };
}
