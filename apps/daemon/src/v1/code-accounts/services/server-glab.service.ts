import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { Inject, Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import {
  downloadReleased,
  type ReleasedArchive,
  ReleaseNotTakenError,
} from '../../../utils/released-archive';
import {
  CODE_COMMAND_RUNNER,
  type CodeCommandRunner,
} from '../code-accounts.types';
import { GLAB_SINCE } from '../utils/glab-release';
import { CodeToolsService } from './code-tools.service';

/** The release a server takes, or null where there is none for it. */
export const GLAB_RELEASE = Symbol('GLAB_RELEASE');

const UNPACK_MS = 60_000;
const TRIES = 3;
const PAUSE_MS = 1_000;

/**
 * GitLab's own tool on a server: the one of the distribution is years behind,
 * so a server without a fitting one gets the release this Geniro was made with,
 * into the folder of its user and never as root.
 */
@Injectable()
export class ServerGlab {
  private installing: Promise<void> | null = null;

  constructor(
    private readonly tools: CodeToolsService,
    @Inject(GLAB_RELEASE) private readonly release: ReleasedArchive | null,
    @Inject(CODE_COMMAND_RUNNER) private readonly command: CodeCommandRunner,
  ) {}

  /** Whether one is there that can sign a server in by itself. */
  async fits(): Promise<boolean> {
    if (this.tools.find('glab') === null) {
      return false;
    }
    const { stdout } = await this.tools.run('glab', ['--version']);
    const [, major, minor] = /\bglab (\d+)\.(\d+)/u.exec(stdout) ?? [];
    return (
      Number(major) > GLAB_SINCE[0] ||
      (Number(major) === GLAB_SINCE[0] && Number(minor) >= GLAB_SINCE[1])
    );
  }

  /** Ends with a fitting one in place, or throws the sentence that says why not. */
  install(): Promise<void> {
    this.installing ??= this.put().finally(() => {
      this.installing = null;
    });
    return this.installing;
  }

  private async put(): Promise<void> {
    if (await this.fits()) {
      return;
    }
    if (this.release === null) {
      throw notInstalled('GitLab makes none for this kind of computer');
    }
    const archive = await this.download(this.release).catch(
      (error: unknown) => {
        throw notInstalled(
          error instanceof ReleaseNotTakenError && error.why === 'other-file'
            ? 'the download is not the file GitLab published'
            : 'gitlab.com did not give it',
        );
      },
    );
    const folder = join(homedir(), '.local', 'bin');
    try {
      await mkdir(folder, { recursive: true });
      const aside = await mkdtemp(join(folder, '.glab-'));
      try {
        await this.unpack(archive, aside);
        await rename(join(aside, 'bin', 'glab'), join(folder, 'glab'));
      } finally {
        await rm(aside, { recursive: true, force: true });
      }
    } catch {
      throw notInstalled(`${folder} could not be written`);
    }
    onPath(folder);
  }

  /** Nobody pressed for it, so a connection that broke off at once is made again before anybody is asked to. */
  private async download(release: ReleasedArchive): Promise<Buffer> {
    for (let left = TRIES - 1; ; left -= 1) {
      try {
        return await downloadReleased(release);
      } catch (error) {
        const isWorthIt =
          error instanceof ReleaseNotTakenError &&
          error.why === 'unreachable' &&
          left > 0;
        if (!isWorthIt) {
          throw error;
        }
        await sleep(PAUSE_MS);
      }
    }
  }

  private async unpack(archive: Buffer, aside: string): Promise<void> {
    const packed = join(aside, 'glab.tar.gz');
    await writeFile(packed, archive, { mode: 0o600 });
    const { code } = await this.command({
      label: 'code-accounts:unpack-glab',
      command: 'tar',
      args: ['-xzf', packed, '-C', aside, 'bin/glab'],
      timeoutMs: UNPACK_MS,
    });
    if (code !== 0) {
      throw new Error('tar did not unpack it');
    }
    await chmod(join(aside, 'bin', 'glab'), 0o755);
  }
}

/** A login shell names the folder only once it is there, so agents started before the next restart would miss it. */
function onPath(folder: string): void {
  const path = process.env.PATH ?? '';
  if (!path.split(delimiter).includes(folder)) {
    process.env.PATH = [folder, path].filter(Boolean).join(delimiter);
  }
}

function notInstalled(why: string): ConflictException {
  return new ConflictException(
    'GLAB_NOT_INSTALLED',
    `GitLab’s command-line tool was not installed: ${why}.`,
  );
}
