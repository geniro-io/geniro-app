import {
  closeSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { extname, isAbsolute, resolve } from 'node:path';

import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  BaseException,
  NotFoundException,
} from '@packages/common';

import {
  type AttachmentMediaType,
  type LocalImageSizesWire,
  type LocalImageWire,
  MAX_LOCAL_IMAGE_BYTES,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import {
  type ArtifactFileKind,
  openArtifactFile,
} from '../utils/artifact-image-policy';
import { type PictureSize, pictureSizeOf } from '../utils/picture-size';

/**
 * File extension → the media type a data URL must declare for it.
 *
 * TWIN PARSER: `PICTURE_EXTENSIONS` in
 * `apps/ui/src/renderer/chats/markdown-paths.ts`, which links any other file
 * instead of asking for it here.
 */
const IMAGE_EXTENSIONS: Record<string, AttachmentMediaType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

const CARD_IMAGES: ArtifactFileKind = {
  code: 'IMAGE',
  noun: 'image',
  plural: 'images',
  drawnBy: 'a card',
};

/**
 * A file on disk an agent referenced from its own markdown, read back for the
 * transcript to display.
 *
 * The gap this closes: an agent that produces a chart, a diagram or a
 * screenshot says so the only way markdown can — `![shot](/tmp/shots/x.png)` —
 * and the renderer showed a broken image every time. Two independent reasons,
 * both of which this route is the answer to. The renderer's CSP is
 * `img-src 'self' data:`, so a `file:` src is refused outright; and a RELATIVE
 * reference (`![](a.png)`, the other form measured in the author's own history)
 * resolves against the app's own origin, which has nothing to do with the
 * folder the agent was working in.
 *
 * **Not confined to the run's cwd**, and that is deliberate rather than an
 * oversight. Both forms the author's own `geniro.db` actually contains are
 * `/tmp/shots/…` — outside any project folder — so a containment rule would
 * refuse the real case while calling itself security. It would also be
 * protecting nothing: the reference was written BY the agent, which already
 * reads the user's disk with the user's own privileges, and the bytes travel
 * to a renderer whose CSP forbids sending them anywhere. What IS enforced is
 * what keeps this an image channel rather than a file-read channel — a known
 * image extension, a real regular file, and a size ceiling — so a path naming
 * something else is refused before it is opened.
 */
@Injectable()
export class LocalImageService {
  constructor(private readonly runs: RunDao) {}

  /**
   * Read one referenced image as base64.
   *
   * A relative path is resolved against the RUN's cwd — the folder the agent
   * was working in when it wrote the reference — which is the only base under
   * which `![](a.png)` means anything.
   */
  async read(runId: string, path: string): Promise<LocalImageWire> {
    const { real, mediaType } = await this.locate(runId, path);
    return {
      path: path.trim(),
      mediaType,
      data: readFileSync(real).toString('base64'),
    };
  }

  /**
   * The pixel size of each referenced image, read from its header, so a
   * transcript can keep a picture's place without its bytes. One {@link read}
   * would refuse carries that refusal's code instead.
   */
  async readSizes(
    runId: string,
    paths: readonly string[],
  ): Promise<LocalImageSizesWire> {
    const images: LocalImageSizesWire['images'] = [];
    for (const path of new Set(paths)) {
      try {
        const { real } = await this.locate(runId, path);
        const size = headerSizeOf(real);
        images.push({
          path,
          width: size?.width ?? null,
          height: size?.height ?? null,
          refusal: null,
        });
      } catch (error) {
        if (
          !(error instanceof BaseException) ||
          !error.errorCode.startsWith('IMAGE_')
        ) {
          throw error;
        }
        images.push({
          path,
          width: null,
          height: null,
          refusal: error.errorCode,
        });
      }
    }
    return { images };
  }

  /**
   * The same read with no RUN behind it, confined to `allowedRoots` — for a
   * board card, whose pictures are absolute paths and whose panel a paired
   * device can open, and for the picture a user confirms a goal by. Judged by `openArtifactFile`, the rule copying onto a card
   * applies: as written and on its real path, so a link leading out of the
   * folders is refused, and a hard link is refused outright. The bytes come
   * from the descriptor that judgment opened.
   */
  readWithin(path: string, allowedRoots: readonly string[]): LocalImageWire {
    const trimmed = path.trim();
    this.assertImagePath(trimmed);
    const opened = openArtifactFile(trimmed, allowedRoots, CARD_IMAGES);
    try {
      const mediaType = realImageType(trimmed, opened.real);
      assertDisplayable(trimmed, opened.size);
      return {
        path: trimmed,
        mediaType,
        data: readFileSync(opened.fd).toString('base64'),
      };
    } finally {
      closeSync(opened.fd);
    }
  }

  /**
   * The three refusals that keep this an IMAGE channel rather than a file-read
   * one, applied identically by both entry points — on the name as WRITTEN,
   * before anything is opened. The extension is checked again on the REAL
   * path in {@link locate}, and that second check is the one that decides.
   */
  private assertImagePath(trimmed: string): AttachmentMediaType {
    if (trimmed === '') {
      throw new BadRequestException(
        'IMAGE_PATH_EMPTY',
        'no image path was given',
      );
    }
    // A URL is not this route's business, and answering one would turn a
    // filesystem read into a fetch the local-first constraint forbids. The
    // renderer refuses these before asking; this is the second door.
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
      throw new BadRequestException(
        'IMAGE_PATH_NOT_LOCAL',
        `${trimmed} is not a path on this machine`,
      );
    }
    const mediaType = IMAGE_EXTENSIONS[extname(trimmed).toLowerCase()];
    if (mediaType === undefined) {
      throw new BadRequestException(
        'IMAGE_TYPE_UNSUPPORTED',
        `${trimmed} is not one of ${Object.keys(IMAGE_EXTENSIONS).join(', ')}`,
      );
    }
    return mediaType;
  }

  /** The file a reference names, once it has passed every refusal. */
  private async locate(
    runId: string,
    path: string,
  ): Promise<{ real: string; mediaType: AttachmentMediaType }> {
    const trimmed = path.trim();
    this.assertImagePath(trimmed);
    const absolute = isAbsolute(trimmed)
      ? trimmed
      : resolve(await this.cwdOf(runId), trimmed);
    let real: string;
    try {
      // Canonicalized before the stat, so the size and the file-kind checks and
      // the read all decide about the SAME file — a symlink swapped between
      // them would otherwise be checked as one thing and read as another.
      real = realpathSync(absolute);
    } catch {
      throw new NotFoundException('IMAGE_NOT_FOUND', `no file at ${absolute}`);
    }
    const mediaType = realImageType(absolute, real);
    const stat = statSync(real);
    if (!stat.isFile()) {
      throw new BadRequestException(
        'IMAGE_NOT_A_FILE',
        `${absolute} is not a file`,
      );
    }
    assertDisplayable(absolute, stat.size);
    return { real, mediaType };
  }

  /**
   * The folder a relative reference is measured from.
   *
   * A missing run is a 404 rather than a silent fall back to the daemon's own
   * cwd: resolving against whatever directory the daemon happens to have been
   * started in would read a file the agent never named.
   */
  private async cwdOf(runId: string): Promise<string> {
    const run = await this.runs.getById(runId);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run ${runId}`);
    }
    // A run's cwd is nullable on the row, and a relative reference has nothing
    // to be measured from without one. Refused rather than guessed: falling
    // back to the daemon's own working directory would read whatever file
    // happened to sit there under the agent's name for it.
    if (run.cwd === null) {
      throw new BadRequestException(
        'IMAGE_PATH_RELATIVE',
        `run ${runId} has no working directory, so a relative image path cannot be resolved`,
      );
    }
    return run.cwd;
  }
}

/** Null too for a file that cannot be opened: reading the picture itself then says why. */
function headerSizeOf(real: string): PictureSize | null {
  let fd: number;
  try {
    fd = openSync(real, 'r');
  } catch {
    return null;
  }
  try {
    return pictureSizeOf((offset, length) => {
      const bytes = Buffer.alloc(length);
      return bytes.subarray(0, readSync(fd, bytes, 0, length, offset));
    });
  } finally {
    closeSync(fd);
  }
}

/**
 * The media type of the file actually READ, not of the name the agent wrote:
 * checked on the name alone, `/tmp/x.png -> ~/.ssh/id_rsa` passed and the key
 * was served. A `.png` link to a JPEG is declared as what it is.
 */
function realImageType(written: string, real: string): AttachmentMediaType {
  const mediaType = IMAGE_EXTENSIONS[extname(real).toLowerCase()];
  if (mediaType === undefined) {
    throw new BadRequestException(
      'IMAGE_TYPE_UNSUPPORTED',
      `${written} does not resolve to one of ${Object.keys(IMAGE_EXTENSIONS).join(', ')}`,
    );
  }
  return mediaType;
}

function assertDisplayable(written: string, size: number): void {
  if (size > MAX_LOCAL_IMAGE_BYTES) {
    throw new BadRequestException(
      'IMAGE_TOO_LARGE',
      `${written} is larger than the ${Math.floor(
        MAX_LOCAL_IMAGE_BYTES / 1024 / 1024,
      )}MB display limit`,
    );
  }
}
