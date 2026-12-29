import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  type Stats,
  statSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import { DAEMON_PIDFILE_NAME } from '../../../utils/handshake';
import { ProjectDao } from '../../projects/dao/project.dao';
import {
  FILE_VIEW_HEAD_BYTES,
  type LocalFileWire,
  MAX_FILE_VIEW_BYTES,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { isWithinFolders } from '../utils/artifact-image-policy';
import { fsErrorCode } from '../utils/fs-error-code';
import {
  isGeniroCredentialFile,
  isGeniroOwnData,
} from '../utils/geniro-own-data';
import { localMediaRoots } from '../utils/local-media-roots';
import { scriptReadRoots } from '../utils/read-roots';
import { SECRETS_FILE_NAME } from '../utils/secret-file-store';
import { isSensitivePath } from '../utils/sensitive-path';
import { RunNamedPathsService } from './run-named-paths.service';

/** How long a confirmation stays good for the file it was given for. */
export const FILE_VIEW_CONFIRM_TTL_MS = 10 * 60 * 1000;

/** Confirmations kept at once; the oldest is forgotten past this. */
const MAX_PENDING_CONFIRMATIONS = 256;

/** Bytes looked at for a NUL, the mark of a binary file (git's own test). */
const BINARY_SNIFF_BYTES = 8000;

/** One file the user may now read once: the scope it was asked in and the file itself. */
interface Confirmation {
  scope: string;
  real: string;
  dev: number;
  ino: number;
  expiresAt: number;
}

/** What a read may do beyond the plain answer. */
export interface LocalFileReadOptions {
  /** The token an earlier answer gave for this file, after the user confirmed. */
  confirm?: string;
  /** Read only the head of a file too large to show whole. */
  head?: boolean;
}

/**
 * A local file a link in a chat or on a card names, read for the file viewer.
 *
 * A file inside the folders the thread works in is read at once. A file outside
 * them (judged as written and on its real path, so a link leading out counts as
 * outside), a hard link (whose contents may live anywhere) or one whose name
 * says it holds a secret is answered with `confirm` and a token, never its
 * text: only a second read carrying that token reads it. The token is minted
 * here, good once, for {@link FILE_VIEW_CONFIRM_TTL_MS}, for the same scope and
 * the same file (device and inode of the real path), so a confirmation cannot
 * be replayed for another file or a file swapped in under the same name. A
 * client that holds the launch token, or a paired device, can still take both
 * steps itself: the confirmation keeps the user from being shown a secret
 * unasked, it is not an access control against the device the user paired.
 * Geniro's own data folder (its launch token, settings, database and logs) is
 * refused outright, asked or not, except the files it keeps for chats and cards
 * ({@link isGeniroOwnData}).
 *
 * The file is opened without following a link at its last step and without
 * blocking (a FIFO), its text read only up to {@link MAX_FILE_VIEW_BYTES} or,
 * asked for its head, {@link FILE_VIEW_HEAD_BYTES}. Bytes with a NUL in their
 * start or that do not decode as UTF-8 are binary and never sent as text.
 */
@Injectable()
export class LocalFileService {
  private readonly confirmations = new Map<string, Confirmation>();

  /** Geniro's own data folder, whose files are never shown. */
  protected readonly dataFolder: string = environment.userDataDir;

  /** Geniro's own files with a credential in them that live elsewhere: never shown, in a work folder or not. */
  protected readonly credentialFiles: readonly string[] = [
    ...(environment.serverEnvFile === null ? [] : [environment.serverEnvFile]),
    join(this.dataFolder, SECRETS_FILE_NAME),
    join(this.dataFolder, DAEMON_PIDFILE_NAME),
  ];

  constructor(
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly projects: ProjectDao,
    private readonly namedPaths: RunNamedPathsService,
  ) {}

  /** A file a run's transcript names, judged against that run's folders. */
  async readForRun(
    runId: string,
    path: string,
    options: LocalFileReadOptions,
  ): Promise<LocalFileWire> {
    return this.read(
      `run:${runId}`,
      path,
      await this.rootsOfRun(runId),
      options,
    );
  }

  /**
   * Reads one file, as {@link LocalFileService} describes, judged against
   * `roots`. `scope` names who asks (a run, a card), so a token given to one
   * is not good for another.
   */
  read(
    scope: string,
    path: string,
    roots: readonly string[],
    options: LocalFileReadOptions = {},
  ): LocalFileWire {
    const asked = path.trim();
    if (!isAbsolute(asked) || asked.includes('\u0000')) {
      throw new BadRequestException(
        'FILE_PATH_NOT_ABSOLUTE',
        `${asked} is not an absolute path on this machine`,
      );
    }
    const real = this.realPathOf(asked);
    if (isGeniroCredentialFile(real, this.credentialFiles)) {
      throw new ForbiddenException(
        'FILE_GENIRO_OWN_DATA',
        `${asked} holds keys of this machine and is never shown`,
      );
    }
    if (
      isGeniroOwnData(asked, this.dataFolder, roots) ||
      isGeniroOwnData(real, this.dataFolder, roots)
    ) {
      throw new ForbiddenException(
        'FILE_GENIRO_OWN_DATA',
        `${asked} is in Geniro's own data folder, which holds its keys and settings, and is never shown`,
      );
    }
    const kind = this.statOf(asked, real);
    if (kind.isDirectory()) {
      return answer(asked, { state: 'folder' });
    }
    if (!kind.isFile()) {
      return answer(asked, { state: 'binary', size: kind.size });
    }
    const fd = this.open(asked, real);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile()) {
        return answer(asked, { state: 'binary', size: stat.size });
      }
      const confirmReason =
        isSensitivePath(asked) || isSensitivePath(real)
          ? 'sensitive'
          : !isWrittenWithin(asked, roots) || !isWithinFolders(real, roots)
            ? 'outside'
            : stat.nlink > 1
              ? 'linked'
              : null;
      const file = { scope, real, dev: stat.dev, ino: stat.ino };
      const confirmed =
        confirmReason === null ||
        (options.confirm !== undefined && this.holds(options.confirm, file));
      if (!confirmed) {
        return answer(asked, {
          state: 'confirm',
          size: stat.size,
          confirmReason,
          confirmToken: this.mint(file),
        });
      }
      if (stat.size > MAX_FILE_VIEW_BYTES && options.head !== true) {
        return answer(asked, { state: 'too-large', size: stat.size });
      }
      const limit = Math.min(
        stat.size,
        stat.size > MAX_FILE_VIEW_BYTES
          ? FILE_VIEW_HEAD_BYTES
          : MAX_FILE_VIEW_BYTES,
      );
      const bytes = readUpTo(fd, limit);
      const truncated = stat.size > bytes.length;
      const text = textOf(bytes, truncated);
      if (text === null) {
        return answer(asked, { state: 'binary', size: stat.size });
      }
      if (options.confirm !== undefined) {
        this.confirmations.delete(options.confirm);
      }
      return answer(asked, {
        state: 'text',
        size: stat.size,
        text,
        truncated,
      });
    } finally {
      closeSync(fd);
    }
  }

  /**
   * The folders a run's files are read from without a question: its own
   * folder and the other worktrees of its repository its tool calls name, its
   * project's folder, and the temp folders agents write scratch files to.
   */
  async rootsOfRun(runId: string): Promise<string[]> {
    const em = this.em.fork();
    const run = await this.runs.getById(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run ${runId}`);
    }
    const own =
      run.cwd === null
        ? []
        : await scriptReadRoots(
            run.cwd,
            async (candidates) =>
              (await this.namedPaths.named(runId, candidates)).named,
          );
    const project =
      run.projectId === null
        ? null
        : await this.projects.getById(run.projectId, em);
    return [
      ...new Set([
        ...localMediaRoots(run.cwd),
        ...own,
        ...(project?.folder ? [project.folder] : []),
      ]),
    ];
  }

  private realPathOf(asked: string): string {
    try {
      return realpathSync(asked);
    } catch (error) {
      throw refusalOf(asked, error);
    }
  }

  private statOf(asked: string, real: string): Stats {
    try {
      return statSync(real);
    } catch (error) {
      throw refusalOf(asked, error);
    }
  }

  private open(asked: string, real: string): number {
    try {
      return openSync(
        real,
        fsConstants.O_RDONLY | fsConstants.O_NONBLOCK | fsConstants.O_NOFOLLOW,
      );
    } catch (error) {
      throw refusalOf(asked, error);
    }
  }

  private mint(file: Omit<Confirmation, 'expiresAt'>): string {
    const token = randomBytes(24).toString('hex');
    this.forgetExpired();
    if (this.confirmations.size >= MAX_PENDING_CONFIRMATIONS) {
      const oldest = this.confirmations.keys().next().value;
      if (oldest !== undefined) {
        this.confirmations.delete(oldest);
      }
    }
    this.confirmations.set(token, {
      ...file,
      expiresAt: Date.now() + FILE_VIEW_CONFIRM_TTL_MS,
    });
    return token;
  }

  private holds(token: string, file: Omit<Confirmation, 'expiresAt'>): boolean {
    this.forgetExpired();
    const held = this.confirmations.get(token);
    return (
      held !== undefined &&
      held.scope === file.scope &&
      held.real === file.real &&
      held.dev === file.dev &&
      held.ino === file.ino
    );
  }

  private forgetExpired(): void {
    const now = Date.now();
    for (const [token, held] of this.confirmations) {
      if (held.expiresAt <= now) {
        this.confirmations.delete(token);
      }
    }
  }
}

function answer(
  path: string,
  fields: Partial<LocalFileWire> & Pick<LocalFileWire, 'state'>,
): LocalFileWire {
  return {
    path,
    size: null,
    text: null,
    truncated: false,
    confirmReason: null,
    confirmToken: null,
    limitBytes: MAX_FILE_VIEW_BYTES,
    ...fields,
  };
}

/**
 * Whether a path, as written, lies inside `roots`: its folder is read on its
 * real path (`/var` is `/private/var` on macOS) and its last step as it is,
 * so a link at that step still counts as where it is written.
 */
function isWrittenWithin(asked: string, roots: readonly string[]): boolean {
  if (isWithinFolders(asked, roots)) {
    return true;
  }
  try {
    return isWithinFolders(
      join(realpathSync(dirname(resolve(asked))), basename(asked)),
      roots,
    );
  } catch {
    return false;
  }
}

function refusalOf(
  asked: string,
  error: unknown,
): NotFoundException | BadRequestException {
  const code = fsErrorCode(error);
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return new NotFoundException('FILE_NOT_FOUND', `no file at ${asked}`);
  }
  return new BadRequestException(
    'FILE_UNREADABLE',
    `${asked} cannot be read (${code})`,
  );
}

function readUpTo(fd: number, limit: number): Buffer {
  const buffer = Buffer.alloc(limit);
  let filled = 0;
  while (filled < limit) {
    const read = readSync(fd, buffer, filled, limit - filled, filled);
    if (read === 0) {
      break;
    }
    filled += read;
  }
  return buffer.subarray(0, filled);
}

function wideEncodingOf(bytes: Buffer): 'utf-16le' | 'utf-16be' | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes[2] === 0 && bytes[3] === 0 ? null : 'utf-16le';
  }
  return bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
}

/**
 * The bytes as UTF-8 text, or as the UTF-16 their byte order mark names, or
 * null when they are not text. A head cut inside a character loses that
 * character's first bytes rather than calling the file binary.
 */
export function textOf(bytes: Buffer, cut: boolean): string | null {
  const wide = wideEncodingOf(bytes);
  if (wide === null && bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    return null;
  }
  const decoder = new TextDecoder(wide ?? 'utf-8', { fatal: true });
  for (let drop = 0; drop <= (cut ? 3 : 0); drop += 1) {
    try {
      return decoder.decode(bytes.subarray(0, bytes.length - drop));
    } catch {
      continue;
    }
  }
  return null;
}
