import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';

import { mintToken } from '../../../auth/mint-token';
import { safeEqual } from '../../../auth/safe-equal';
import { environment } from '../../../environments';
import { atomicWriteSync } from '../../../utils/atomic-file';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  ARTIFACT_ID_PATTERN,
  type ArtifactAnswersWire,
  ArtifactAnswersWireSchema,
  type ArtifactKind,
  ArtifactKindSchema,
  type ArtifactMediaFile,
  type ArtifactPatch,
  type HostArtifact,
  type HostArtifactFields,
  type HostArtifactOutcome,
  type HostArtifactRow,
  type HostToolFailure,
  type KeptArtifactAnswers,
  MAX_ARTIFACT_ANSWERS_BYTES,
  MAX_ARTIFACT_HTML_BYTES,
  MAX_ARTIFACT_ID_LENGTH,
  type PublishedArtifactMarkup,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import { applyArtifactEdits } from '../utils/artifact-edits';
import {
  ARTIFACT_IMAGE_FILE,
  ARTIFACT_IMAGE_MEDIA_TYPE,
  ARTIFACT_IMAGES_DIR,
  ARTIFACT_MEDIA_DIR,
  ARTIFACT_MEDIA_FILE,
  ARTIFACT_MEDIA_TYPE,
  ARTIFACT_NESTING_TOO_DEEP,
  type ArtifactImageMediaType,
  imageTagsAreWhole,
  isArtifactImageExtension,
  isArtifactMediaExtension,
  isLocalSource,
  mapImageSources,
  mapStoredImageSources,
} from '../utils/artifact-html-images';
import {
  localPathOf,
  MAX_ARTIFACT_PAGE_IMAGE_BYTES,
  MAX_ARTIFACT_PAGE_IMAGES,
  megabytes,
  readArtifactImage,
} from '../utils/artifact-image-policy';
import { checkArtifactMarkup } from '../utils/artifact-markup-check';
import { renderArtifactPage, withInlineImages } from '../utils/artifact-page';
import {
  copyPageMedia,
  type MediaBase,
  openPageMedia,
  type PageMedia,
  readStoredNames,
  withStoredMedia,
} from '../utils/artifact-page-media';
import { readArtifactRow } from '../utils/artifact-row';
import type { ArtifactFormat } from '../utils/artifact-runtime';
import { fsErrorCode } from '../utils/fs-error-code';
import { localMediaRoots, systemMediaRoots } from '../utils/local-media-roots';

/** Constructor options — test seams, not user config. */
export interface ArtifactStoreOptions {
  /** Artifacts root (test seam); default `<userData>/artifacts`. */
  root?: string;
  /**
   * Where a run's working folder is read from, for the images a page may draw
   * from it. Absent in a test that makes no image — and then the only folders an
   * image may come from are the system temp ones.
   */
  runs?: Pick<RunDao, 'getById'>;
  /**
   * The run's `show_artifact` rows, oldest first: where a page's title is read
   * from when edits name none.
   */
  artifactRows?: (runId: string) => ReturnType<ItemDao['artifactRows']>;
}

/** What one published artifact is, once it is on disk. */
export interface StoredArtifact {
  artifactId: string;
  version: number;
  /** The title this publish named, else the one the page already had. */
  title: string;
  key: string;
  /** The page's kind: the one this publish named, else the one its previous version kept. */
  kind: ArtifactKind | null;
  /** What the markup check found, for a version of the component format; null for a legacy one. */
  markup: PublishedArtifactMarkup | null;
}

/** What a stored page tells the agent that published it. */
export function publishedOutcomeOf(
  stored: StoredArtifact,
): HostArtifactOutcome {
  return {
    status: 'published',
    artifactId: stored.artifactId,
    version: stored.version,
    title: stored.title,
    ...(stored.markup === null ? {} : { markup: stored.markup }),
  };
}

/** The transcript row that announces a stored page. */
export function hostArtifactRowOf(
  stored: StoredArtifact,
  artifact: Pick<HostArtifactFields, 'summary'>,
): HostArtifactRow {
  return {
    artifactId: stored.artifactId,
    version: stored.version,
    title: stored.title,
    key: stored.key,
    ...(artifact.summary === undefined ? {} : { summary: artifact.summary }),
    ...(stored.kind === null ? {} : { kind: stored.kind }),
  };
}

/** A publish either landed, or was refused for a reason the agent can act on. */
/** A refusal the agent acts on, or, with `failure`, a page geniro could not store or read back. */
type ArtifactStoreRefusal = {
  ok: false;
  reason: string;
  failure?: HostToolFailure;
};

export type ArtifactPublishResult =
  { ok: true; stored: StoredArtifact } | ArtifactStoreRefusal;

/** A page as a publish would serve it, never stored. */
export interface ArtifactPreviewPage {
  /** The page's id when the call named one or edits a published page. */
  artifactId: string | null;
  title: string;
  kind: ArtifactKind | null;
  markup: PublishedArtifactMarkup | null;
  /** The framed document, house style and page runtime included. */
  html: string;
}

export type ArtifactPreviewResult =
  { ok: true; preview: ArtifactPreviewPage } | ArtifactStoreRefusal;

interface PreparedPublish {
  ok: true;
  base: PatchBase | null;
  source: string;
  title: string;
  page: PreparedPage;
  media: PageMedia;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What `meta.json` holds beside an artifact's versions. */
interface ArtifactMeta {
  key: string;
  version: number;
  kind?: ArtifactKind;
  /**
   * The first version published as a whole page once the component set existed:
   * it and every later version are of the component format. Absent, every
   * version is legacy, and so is every edit of the page.
   */
  formatFrom?: number;
}

/** One distinct image a page references, read and named by the hash of its bytes. */
interface PageImage {
  name: string;
  bytes: Buffer;
}

/** A page with its image references rewritten, and the images it needs stored. */
interface PreparedPage {
  html: string;
  images: PageImage[];
  pictures: Map<string, string>;
}

interface PatchBase extends MediaBase {
  artifactId: string;
  version: number;
  pictures: ReadonlyMap<string, string>;
}

/** `<userData>/` directory published pages live in, one folder per run. */
export const ARTIFACTS_DIR_NAME = 'artifacts';

/**
 * The HTML pages agents publish with `show_artifact`, stored as files under
 * `<userData>/artifacts/<runId>/<artifactId>/`.
 *
 * Files rather than SQLite rows for {@link AttachmentStoreService}'s reason and
 * one of its own. The storage split keeps blobs out of the database; and a page
 * is reached by the renderer as a FRAMED URL, so the bytes have to be something
 * an HTTP route can stream without the row that named it being loaded first.
 *
 * A version is never overwritten and never pruned: a transcript row names the
 * version it published, so an older row in the scrollback goes on opening the
 * page it actually announced instead of silently showing whatever the agent
 * wrote last. Every version lives until the run is deleted.
 *
 * Two shapes are validated before anything is joined into a path, and both are
 * shapes this service or its reader minted: a UUID run id, and an artifact id
 * matching {@link ARTIFACT_ID_PATTERN}. So a `..` segment arriving from a route
 * param or from a model's tool call cannot walk out of the artifacts root.
 */
@Injectable()
export class ArtifactStoreService {
  private readonly logger = new Logger(ArtifactStoreService.name);
  private readonly root: string;
  private readonly runs: Pick<RunDao, 'getById'> | undefined;
  private readonly artifactRows: ArtifactStoreOptions['artifactRows'];
  /**
   * Runs this process has removed. A publish that was reading its images when the
   * run went away checks this before it writes, so it cannot recreate the run's
   * directory after the removal.
   */
  private readonly removedRuns = new Set<string>();

  constructor(options: ArtifactStoreOptions = {}) {
    this.root =
      options.root ?? join(environment.userDataDir, ARTIFACTS_DIR_NAME);
    this.runs = options.runs;
    this.artifactRows = options.artifactRows;
  }

  /**
   * Everything a publish checks before it writes: the page or the edits resolved
   * against the latest version, the size, the pictures read and the audio and
   * video opened. Reads only, so a preview runs it too.
   */
  private async prepare(
    runId: string,
    artifact: HostArtifact,
  ): Promise<PreparedPublish | ArtifactStoreRefusal> {
    if (!UUID.test(runId)) {
      return {
        ok: false,
        reason: 'the run is not one artifacts can be stored for',
      };
    }
    let source: string;
    let base: PatchBase | null = null;
    let title = artifact.title;
    if ('patch' in artifact) {
      const resolved = this.resolvePatch(runId, artifact.id, artifact.patch);
      if (!resolved.ok) {
        return resolved;
      }
      base = resolved.base;
      source = resolved.source;
      title ??= await this.titleOf(runId, base.artifactId);
    } else {
      source = artifact.html;
    }
    if (title === undefined) {
      return {
        ok: false,
        reason:
          "no title is recorded for this page — send 'title' with the edits",
      };
    }
    const bytes = Buffer.byteLength(source, 'utf8');
    if (bytes > MAX_ARTIFACT_HTML_BYTES) {
      const limit = Math.floor(MAX_ARTIFACT_HTML_BYTES / 1024);
      return {
        ok: false,
        reason: `the page is ${Math.floor(bytes / 1024)}KB, over the ${limit}KB limit — publish a smaller one`,
      };
    }
    const roots = await this.rootsOf(runId);
    let page: PreparedPage;
    let media: PageMedia;
    try {
      page = this.preparePage(source, base, roots);
      media = openPageMedia(page.html, roots, base);
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        return { ok: false, reason: error.message };
      }
      throw error;
    }
    // The cap is on the page the frame and the download carry, and that is the
    // stored form: each reference has grown from the path the agent wrote to the
    // name the page now holds, so the limit is checked again on the rewritten text.
    const storedBytes = Buffer.byteLength(
      withStoredMedia(page.html, media),
      'utf8',
    );
    if (storedBytes > MAX_ARTIFACT_HTML_BYTES) {
      media.close();
      const limit = Math.floor(MAX_ARTIFACT_HTML_BYTES / 1024);
      return {
        ok: false,
        reason: `the page is ${Math.floor(storedBytes / 1024)}KB once its pictures and media are referenced, over the ${limit}KB limit — publish fewer pictures, or a smaller page`,
      };
    }
    return { ok: true, base, source, title, page, media };
  }

  /**
   * Write one page and return what the transcript row should carry.
   *
   * The size is measured on the ENCODED bytes, which is the only honest limit:
   * a page of mostly non-ASCII text is up to three times its character count,
   * and the ceiling exists to bound what reaches the disk and the frame.
   *
   * An `<img>` source naming a file on this machine is copied into the artifact
   * and the page refers to the copy, so the page keeps working after the file
   * it was read from is gone. Every such image is checked BEFORE anything is
   * written: a refused image refuses the whole page, and nothing of a refused
   * page is left behind to be mistaken for a published one.
   *
   * Republishing under an existing id BUMPS the version and KEEPS the key, so
   * every row ever written for this artifact goes on resolving — a rotated key
   * would silently break the open cards above it in the same transcript.
   */
  async publish(
    runId: string,
    artifact: HostArtifact,
  ): Promise<ArtifactPublishResult> {
    const prepared = await this.prepare(runId, artifact);
    if (!prepared.ok) {
      return prepared;
    }
    const { base, source, title, page, media } = prepared;
    if (this.removedRuns.has(runId)) {
      media.close();
      return { ok: false, reason: RUN_REMOVED_REASON };
    }
    const artifactId = base?.artifactId ?? this.resolveId(artifact.id);
    const dir = join(this.root, runId, artifactId);
    if (base !== null && this.readMeta(dir)?.version !== base.version) {
      media.close();
      return {
        ok: false,
        reason: staleBaseReason(
          base.version,
          this.readMeta(dir)?.version ?? null,
        ),
      };
    }
    // Before the one await: a version's check reads the version before it, which
    // a publish landing in between would replace.
    const earlier = this.readMeta(dir);
    const markup = this.markupOf(dir, source, earlier, base !== null);
    const copied = await this.copyMedia(runId, dir, media);
    if (!copied.ok) {
      return copied;
    }
    const html = withStoredMedia(page.html, media, copied.names);
    // Nothing below awaits, so the run cannot be removed, and no other publish of
    // this artifact can land, between these reads and the writes that follow them.
    if (this.removedRuns.has(runId)) {
      rmSync(join(this.root, runId), { recursive: true, force: true });
      return { ok: false, reason: RUN_REMOVED_REASON };
    }
    const previous = this.readMeta(dir);
    if (base !== null && previous?.version !== base.version) {
      return {
        ok: false,
        reason: staleBaseReason(base.version, previous?.version ?? null),
      };
    }
    if (page.images.length > 0) {
      mkdirSync(join(dir, ARTIFACT_IMAGES_DIR), { recursive: true });
    }
    for (const image of page.images) {
      const file = join(dir, ARTIFACT_IMAGES_DIR, image.name);
      // Named by the hash of its bytes, so a file already there IS this image:
      // a revision that keeps a picture writes nothing for it.
      if (!existsSync(file)) {
        atomicWriteSync(file, image.bytes);
      }
    }
    const kind = artifact.kind ?? previous?.kind;
    const version = (previous?.version ?? 0) + 1;
    const formatFrom =
      previous?.formatFrom ?? (base === null ? version : undefined);
    const meta: ArtifactMeta = {
      key: previous?.key ?? mintToken(),
      version,
      ...(kind === undefined ? {} : { kind }),
      ...(formatFrom === undefined ? {} : { formatFrom }),
    };
    // Registered at the one place this credential comes into existence, which
    // is the rule `CallTokenRegistry.issue` follows for the same reason: the
    // key rides the item payload, and the debug sink writes a preview of every
    // payload into a log the user is invited to paste into a bug report. A
    // reused key is registered again — idempotent per (value, label) — because
    // the first read after a restart is the only chance this process gets.
    registerSecret(meta.key, 'artifact key');
    writeFileSync(join(dir, `v${meta.version}.html`), html, 'utf8');
    const sourcePath = join(dir, sourceFile(meta.version));
    if (html !== source) {
      writeFileSync(sourcePath, source, 'utf8');
    } else {
      rmSync(sourcePath, { force: true });
    }
    writeMapFile(join(dir, picturesFile(meta.version)), page.pictures);
    writeMapFile(
      join(dir, mediaMapFile(meta.version)),
      new Map([...copied.names].filter(([path]) => isAbsolute(path))),
    );
    // The page lands BEFORE the meta that advertises it: a crash between the
    // two leaves an unreferenced file, where the reverse order would leave a
    // meta pointing at a version that does not exist.
    //
    // ATOMIC, unlike the page beside it: this file is read back to decide the
    // next version and the key, so a half-written one reads as absent, which
    // would mint a fresh key and restart at v1 — orphaning every transcript
    // row of that artifact, since each carries the old key.
    atomicWriteSync(join(dir, 'meta.json'), JSON.stringify(meta));
    if (markup !== null) {
      this.logger.log(
        `artifact markup check: version ${meta.version}, ${markup.warnings.length} warnings, ${markup.carried.length} carried, ${markup.customBlocks} custom blocks`,
      );
    }
    return {
      ok: true,
      stored: {
        artifactId,
        version: meta.version,
        title,
        key: meta.key,
        kind: meta.kind ?? null,
        markup,
      },
    };
  }

  /**
   * The page a publish would store, as the frame would be served it, without
   * writing anything: no version, no meta, no picture or media copy. Its pictures
   * travel inline; its audio and video are checked but not copied, so they do
   * not play.
   */
  async preview(
    runId: string,
    artifact: HostArtifact,
  ): Promise<ArtifactPreviewResult> {
    const prepared = await this.prepare(runId, artifact);
    if (!prepared.ok) {
      return prepared;
    }
    const { base, source, title, page, media } = prepared;
    media.close();
    const artifactId = base?.artifactId ?? artifact.id ?? null;
    const dir = join(this.root, runId, artifactId ?? '');
    const earlier = artifactId === null ? null : this.readMeta(dir);
    const markup = this.markupOf(dir, source, earlier, base !== null);
    const kind = artifact.kind ?? earlier?.kind ?? null;
    const images = new Map(page.images.map((image) => [image.name, image]));
    const html = renderArtifactPage(
      withInlineImages(page.html, (file) => {
        const image = images.get(file);
        const extension = file.slice(file.lastIndexOf('.') + 1);
        return image === undefined || !isArtifactImageExtension(extension)
          ? null
          : {
              mediaType: ARTIFACT_IMAGE_MEDIA_TYPE[extension],
              bytes: image.bytes,
            };
      }),
      kind,
      markup === null ? 'legacy' : 'components',
    );
    return { ok: true, preview: { artifactId, title, kind, markup, html } };
  }

  /**
   * The markup check of a version about to be published, or null for one of the
   * legacy format: an edit of a page whose versions all predate the component
   * set (user decision: partial edits follow the old rules). A whole page is
   * always of the component format. The previous version's warnings are read
   * again from its source, so the ones still open are named as carried.
   */
  private markupOf(
    dir: string,
    source: string,
    earlier: ArtifactMeta | null,
    edit: boolean,
  ): PublishedArtifactMarkup | null {
    if (edit && earlier?.formatFrom === undefined) {
      return null;
    }
    const report = checkArtifactMarkup(source);
    const open = this.openWarningsOf(dir, earlier);
    if (earlier === null || open === null) {
      return { ...report, previousVersion: null, carried: [] };
    }
    return {
      ...report,
      previousVersion: earlier.version,
      carried: report.warnings.flatMap((warning, index) =>
        open.has(warningKey(warning)) ? [index + 1] : [],
      ),
    };
  }

  /**
   * The warnings the previous version of a component-format page left open, or
   * null when there is nothing to compare with: no such version, one that cannot
   * be read, or one nested past where a browser stops nesting, which an earlier
   * build stored and which is not parsed again.
   */
  private openWarningsOf(
    dir: string,
    earlier: ArtifactMeta | null,
  ): Set<string> | null {
    if (
      earlier === null ||
      formatOfVersion(earlier, earlier.version) !== 'components'
    ) {
      return null;
    }
    const previous = this.readVersionSource(dir, earlier.version);
    if (previous === null) {
      return null;
    }
    try {
      return new Set(checkArtifactMarkup(previous).warnings.map(warningKey));
    } catch (error) {
      if (
        error instanceof BadRequestException &&
        error.errorCode === ARTIFACT_NESTING_TOO_DEEP
      ) {
        return null;
      }
      throw error;
    }
  }

  /** The title the page's newest row carries, or undefined when the run has none. */
  private async titleOf(
    runId: string,
    artifactId: string,
  ): Promise<string | undefined> {
    const rows = (await this.artifactRows?.(runId)) ?? [];
    for (const row of rows.toReversed()) {
      const page = readArtifactRow(row);
      if (page?.artifactId === artifactId) {
        return page.title;
      }
    }
    return undefined;
  }

  /**
   * One stored page's HTML, or null when the request names nothing this store
   * holds or presents the wrong key.
   *
   * ONE null for every failure, deliberately: the caller is an HTTP route with
   * no session, so distinguishing "no such artifact" from "wrong key" would let
   * an unauthenticated prober enumerate which artifacts a run holds.
   */
  read(
    runId: string,
    artifactId: string,
    version: number,
    key: string,
  ): string | null {
    if (!Number.isInteger(version) || version < 1) {
      return null;
    }
    const dir = this.locate(runId, artifactId, key);
    if (dir === null) {
      return null;
    }
    try {
      return readFileSync(join(dir, `v${version}.html`), 'utf8');
    } catch (error) {
      this.logger.warn(
        `could not read version ${version} of artifact ${artifactId}: ${fsErrorCode(error)}`,
      );
      return null;
    }
  }

  /**
   * The newest stored version of an artifact and its serving key, or null when
   * the run holds no such artifact.
   *
   * For an in-process caller that already has the right to the page — the
   * share path, acting on the user's press or a switch the user turned on. No
   * route may hand this out: the key is the only thing guarding the page.
   */
  latest(
    runId: string,
    artifactId: string,
  ): { version: number; key: string } | null {
    const dir = this.artifactDir(runId, artifactId);
    if (dir === null) {
      return null;
    }
    const meta = this.readMeta(dir);
    if (meta === null) {
      return null;
    }
    registerSecret(meta.key, 'artifact key');
    return { version: meta.version, key: meta.key };
  }

  /**
   * The kind a page was published under, or null when it named none or the
   * request names nothing this store holds under that key.
   */
  kind(runId: string, artifactId: string, key: string): ArtifactKind | null {
    const dir = this.locate(runId, artifactId, key);
    return dir === null ? null : (this.readMeta(dir)?.kind ?? null);
  }

  /**
   * The format one version of a page is read in: `components` from the
   * artifact's `formatFrom` on, `legacy` before it, for an artifact without one
   * and when the request names nothing this store holds under that key.
   */
  format(
    runId: string,
    artifactId: string,
    key: string,
    version: number,
  ): ArtifactFormat {
    const dir = this.locate(runId, artifactId, key);
    const meta = dir === null ? null : this.readMeta(dir);
    return meta === null ? 'legacy' : formatOfVersion(meta, version);
  }

  /**
   * Where one stored audio or video file of a page lies on disk, its size and the
   * type it is served under, or null when the request names nothing this store
   * holds or presents the wrong key — the single null {@link readImage} answers,
   * on the same checks. The route streams the file itself, a range at a time.
   */
  locateMedia(
    runId: string,
    artifactId: string,
    key: string,
    file: string,
  ): ArtifactMediaFile | null {
    if (!ARTIFACT_MEDIA_FILE.test(file)) {
      return null;
    }
    const dir = this.locate(runId, artifactId, key);
    const extension = file.slice(file.lastIndexOf('.') + 1);
    if (dir === null || !isArtifactMediaExtension(extension)) {
      return null;
    }
    const path = join(dir, ARTIFACT_MEDIA_DIR, file);
    try {
      const stat = statSync(path);
      return stat.isFile()
        ? { path, size: stat.size, mediaType: ARTIFACT_MEDIA_TYPE[extension] }
        : null;
    } catch {
      return null;
    }
  }

  /**
   * One image a stored page refers to, or null when the request names nothing
   * this store holds or presents the wrong key.
   *
   * The same single null as {@link read}, for the same reason: the key is the
   * only thing that authorizes a read. The file name must be one this store
   * writes — a hash and an extension — before anything is joined into a path,
   * so a read cannot be walked to any other file in the folder.
   */
  readImage(
    runId: string,
    artifactId: string,
    key: string,
    file: string,
  ): { mediaType: ArtifactImageMediaType; bytes: Buffer } | null {
    if (!ARTIFACT_IMAGE_FILE.test(file)) {
      return null;
    }
    const dir = this.locate(runId, artifactId, key);
    if (dir === null) {
      return null;
    }
    const extension = file.slice(file.lastIndexOf('.') + 1);
    if (!isArtifactImageExtension(extension)) {
      return null;
    }
    try {
      return {
        mediaType: ARTIFACT_IMAGE_MEDIA_TYPE[extension],
        bytes: readFileSync(join(dir, ARTIFACT_IMAGES_DIR, file)),
      };
    } catch (error) {
      this.logger.warn(
        `could not read picture ${file} of artifact ${artifactId}: ${fsErrorCode(error)}`,
      );
      return null;
    }
  }

  /**
   * What the user picked on one page, or null when the run holds no such page.
   * A page nobody answered yet answers no values and no time.
   *
   * For callers that already hold the run: the token-gated chat routes and the
   * run's own agent. No key is asked for, and none may be: the page itself never
   * reaches this, only its host.
   */
  readAnswers(runId: string, artifactId: string): ArtifactAnswersWire | null {
    const dir = this.artifactDir(runId, artifactId);
    if (dir === null || this.readMeta(dir) === null) {
      return null;
    }
    return this.readAnswersIn(dir) ?? { values: {}, updatedAt: null };
  }

  /**
   * Merge the answers a page changed into what was kept — null forgets one — and
   * answer the whole set, or null when the run holds no such page, or `too-large`
   * when the merged set would pass `MAX_ARTIFACT_ANSWERS_BYTES` (nothing is
   * written then). Kept beside the page's versions, so every version reads them
   * and they go with the run. Read and written with no await between, so two
   * saves never interleave.
   */
  mergeAnswers(
    runId: string,
    artifactId: string,
    changes: Record<string, unknown>,
  ): ArtifactAnswersWire | 'too-large' | 'unreadable' | null {
    const dir = this.artifactDir(runId, artifactId);
    if (
      dir === null ||
      this.readMeta(dir) === null ||
      this.removedRuns.has(runId)
    ) {
      return null;
    }
    const kept = this.readKeptAnswers(dir);
    if (kept === 'unreadable') {
      return kept;
    }
    const values = { ...kept };
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) {
        delete values[name];
      } else {
        values[name] = value;
      }
    }
    if (JSON.stringify(values).length > MAX_ARTIFACT_ANSWERS_BYTES) {
      return 'too-large';
    }
    const saved = { values, updatedAt: new Date().toISOString() };
    atomicWriteSync(join(dir, ANSWERS_FILE), JSON.stringify(saved));
    return saved;
  }

  /**
   * The answers a merge starts from: none when the page has no answers file yet,
   * `unreadable` when one is there but cannot be read or parsed — a merge then
   * refuses rather than write over every answer it could not see.
   */
  private readKeptAnswers(dir: string): Record<string, unknown> | 'unreadable' {
    let raw: string;
    try {
      raw = readFileSync(join(dir, ANSWERS_FILE), 'utf8');
    } catch (error) {
      if (fsErrorCode(error) === 'ENOENT') {
        return {};
      }
      this.logger.warn(
        `could not read the answers of an artifact: ${fsErrorCode(error)}`,
      );
      return 'unreadable';
    }
    try {
      const parsed = ArtifactAnswersWireSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data.values : 'unreadable';
    } catch {
      return 'unreadable';
    }
  }

  /** Every page of the run that has answers, newest answer first. */
  listAnswers(runId: string): KeptArtifactAnswers[] {
    if (!UUID.test(runId)) {
      return [];
    }
    let names: string[];
    try {
      names = readdirSync(join(this.root, runId));
    } catch {
      return [];
    }
    const kept: KeptArtifactAnswers[] = [];
    for (const artifactId of names) {
      const dir = this.artifactDir(runId, artifactId);
      const answers = dir === null ? null : this.readAnswersIn(dir);
      if (answers?.updatedAt) {
        kept.push({
          artifactId,
          values: answers.values,
          updatedAt: answers.updatedAt,
        });
      }
    }
    return kept.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private readAnswersIn(dir: string): ArtifactAnswersWire | null {
    const raw = readOrNull(join(dir, ANSWERS_FILE));
    if (raw === null) {
      return null;
    }
    try {
      const parsed = ArtifactAnswersWireSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /** The artifact's directory when the ids are shapes this store mints, else null. */
  private artifactDir(runId: string, artifactId: string): string | null {
    return UUID.test(runId) &&
      ARTIFACT_ID_PATTERN.test(artifactId) &&
      artifactId.length <= MAX_ARTIFACT_ID_LENGTH
      ? join(this.root, runId, artifactId)
      : null;
  }

  /**
   * Delete every artifact of one run, and the run's directory with them.
   *
   * Lives here beside `publish` for {@link AttachmentStoreService.removeRun}'s
   * reason — this service is the only thing that knows the layout. Best-effort
   * and idempotent: a run that never published has no directory, and that is a
   * success rather than an error.
   */
  removeRun(runId: string): void {
    if (!UUID.test(runId)) {
      return;
    }
    this.removedRuns.add(runId);
    rmSync(join(this.root, runId), { recursive: true, force: true });
  }

  /**
   * The artifact's directory when the request names a well-formed artifact and
   * presents its key, else null. The one check both reads of a page share: the key
   * is the only authorization either of them has.
   */
  private locate(
    runId: string,
    artifactId: string,
    key: string,
  ): string | null {
    const dir = this.artifactDir(runId, artifactId);
    const meta = dir === null ? null : this.readMeta(dir);
    if (meta === null || !safeEqual(meta.key, key)) {
      return null;
    }
    return dir;
  }

  /**
   * Read every local image a page references, rewrite the references to the
   * copies, and refuse the page if its tags do not close or its images break a cap.
   *
   * A tag that does not close is refused rather than skipped: a picture inside one
   * would otherwise go missing with nothing said. The caps REFUSE rather than
   * truncate: a page that shows the first forty of its fifty pictures is a wrong
   * page, which is worse than no page. The picture cap counts DISTINCT images; the
   * byte cap counts every reference, because the served page carries each one in
   * full. A spelling repeated on the page is read once; two spellings of one file
   * store one copy, since a copy is named by its bytes.
   *
   * Only markup names a file to read. A revision still carries over, from the
   * copies its version stored, a path an `<img>` in a script string names, and
   * reads nothing for it.
   */
  private preparePage(
    html: string,
    base: PatchBase | null,
    roots: string[],
  ): PreparedPage {
    if (!imageTagsAreWhole(html)) {
      throw new BadRequestException(
        'ARTIFACT_IMAGE_TAG_UNCLOSED',
        'an <img> tag in this page does not close, so a picture in it cannot be read — close every tag',
      );
    }
    const byPath = new Map<string, PageImage>();
    const images = new Map<string, PageImage>();
    const pictures = new Map<string, string>();
    let shown = 0;
    const place = (
      path: string,
      read: () => PageImage,
      remember: boolean,
    ): string => {
      let picture = byPath.get(path);
      if (picture === undefined) {
        const image = read();
        const { name } = image;
        picture = images.get(name);
        if (picture === undefined) {
          if (images.size >= MAX_ARTIFACT_PAGE_IMAGES) {
            throw new BadRequestException(
              'ARTIFACT_TOO_MANY_IMAGES',
              `this page shows more than ${MAX_ARTIFACT_PAGE_IMAGES} images — publish fewer, or split the page`,
            );
          }
          picture = { name, bytes: image.bytes };
          images.set(name, picture);
        }
        byPath.set(path, picture);
        if (remember) {
          pictures.set(path, picture.name);
        }
      }
      shown += picture.bytes.byteLength;
      if (shown > MAX_ARTIFACT_PAGE_IMAGE_BYTES) {
        throw new BadRequestException(
          'ARTIFACT_IMAGES_TOO_LARGE',
          `this page shows more than ${megabytes(MAX_ARTIFACT_PAGE_IMAGE_BYTES)} MB of pictures — a picture counts each time the page shows it, so make the screenshots smaller or show fewer`,
        );
      }
      return `${ARTIFACT_IMAGES_DIR}/${picture.name}`;
    };
    const rewritten = mapImageSources(html, (src) => {
      if (!isLocalSource(src)) {
        return src;
      }
      const stored = base === null ? null : storedImageName(src);
      const path = stored === null ? localPathOf(src) : src;
      return place(
        path,
        () =>
          stored === null || base === null
            ? this.readPageImage(path, roots, base)
            : this.readKeptImage(base, stored),
        stored === null,
      );
    });
    const carried =
      base === null || base.pictures.size === 0
        ? rewritten
        : mapStoredImageSources(rewritten, (src) => {
            if (!isLocalSource(src)) {
              return src;
            }
            const path = localPathOf(src);
            const name = base.pictures.get(path);
            return name === undefined
              ? src
              : place(path, () => this.readKeptImage(base, name), true);
          });
    return { html: carried, images: [...images.values()], pictures };
  }

  /**
   * A local picture a page names, read from disk; for a patch, a file that is gone
   * falls back to the copy stored for that same path, so a text-only edit never
   * fails because a screenshot was cleaned up. A file still there is read again.
   */
  private readPageImage(
    path: string,
    roots: string[],
    base: PatchBase | null,
  ): PageImage {
    try {
      const image = readArtifactImage(path, roots);
      return {
        name: `${createHash('sha256').update(image.bytes).digest('hex')}.${image.extension}`,
        bytes: image.bytes,
      };
    } catch (error) {
      if (!(error instanceof NotFoundException) || base === null) {
        throw error;
      }
      const kept = base.pictures.get(path);
      if (kept === undefined) {
        throw error;
      }
      return this.readKeptImage(base, kept);
    }
  }

  private readKeptImage(base: PatchBase, name: string): PageImage {
    try {
      return {
        name,
        bytes: readFileSync(join(base.dir, ARTIFACT_IMAGES_DIR, name)),
      };
    } catch {
      throw new NotFoundException(
        'IMAGE_NOT_FOUND',
        `the picture ${ARTIFACT_IMAGES_DIR}/${name} is no longer stored with this page — name the picture by its path again`,
      );
    }
  }

  /**
   * The full source a patch produces: the edits applied, in order, to the text the
   * agent published as `baseVersion`, which must be the artifact's latest version.
   * A version stored before sources were kept is its served page.
   */
  private resolvePatch(
    runId: string,
    requested: string | undefined,
    patch: ArtifactPatch,
  ): { ok: true; base: PatchBase; source: string } | ArtifactStoreRefusal {
    if (
      requested === undefined ||
      requested.length > MAX_ARTIFACT_ID_LENGTH ||
      !ARTIFACT_ID_PATTERN.test(requested)
    ) {
      return {
        ok: false,
        reason: 'edits need the artifact_id of a page this run published',
      };
    }
    const dir = join(this.root, runId, requested);
    const meta = this.readMeta(dir);
    if (meta === null) {
      return {
        ok: false,
        reason: `this run has no artifact "${requested}" to edit — publish the whole page with html`,
      };
    }
    if (meta.version !== patch.baseVersion) {
      return {
        ok: false,
        reason: staleBaseReason(patch.baseVersion, meta.version),
      };
    }
    const text = this.readVersionSource(dir, meta.version);
    if (text === null) {
      return {
        ok: false,
        reason: `version ${meta.version} of this page could not be read — publish the whole page with html`,
        failure: 'internal',
      };
    }
    const edited = applyArtifactEdits(
      text,
      patch.edits,
      meta.version,
      MAX_ARTIFACT_HTML_BYTES,
    );
    if (!edited.ok) {
      return edited;
    }
    return {
      ok: true,
      base: {
        artifactId: requested,
        dir,
        version: meta.version,
        pictures: readStoredNames(
          readOrNull(join(dir, picturesFile(meta.version))),
          ARTIFACT_IMAGE_FILE,
        ),
        media: readStoredNames(
          readOrNull(join(dir, mediaMapFile(meta.version))),
          ARTIFACT_MEDIA_FILE,
        ),
      },
      source: edited.text,
    };
  }

  private readVersionSource(dir: string, version: number): string | null {
    for (const file of [sourceFile(version), `v${version}.html`]) {
      try {
        return readFileSync(join(dir, file), 'utf8');
      } catch (error) {
        if (fsErrorCode(error) !== 'ENOENT') {
          this.logger.warn(
            `could not read ${file} of an artifact: ${fsErrorCode(error)}`,
          );
          return null;
        }
      }
    }
    return null;
  }

  /** The folders a page's pictures and media may come from: the system temp ones and the run's own. */
  private async rootsOf(runId: string): Promise<string[]> {
    if (this.runs === undefined) {
      return systemMediaRoots();
    }
    const run = await this.runs.getById(runId);
    return localMediaRoots(run?.cwd ?? null);
  }

  /**
   * Makes the artifact's folder and copies the page's local audio and video into
   * it, closing every file it opened whatever happens. A copy that fails refuses
   * the page; the folder stays, since a publish of the same artifact running
   * alongside may be writing into it.
   */
  private async copyMedia(
    runId: string,
    dir: string,
    media: PageMedia,
  ): Promise<{ ok: true; names: Map<string, string> } | ArtifactStoreRefusal> {
    try {
      mkdirSync(dir, { recursive: true });
      if (media.sources.size === 0) {
        return { ok: true, names: new Map() };
      }
      mkdirSync(join(dir, ARTIFACT_MEDIA_DIR), { recursive: true });
      return { ok: true, names: await copyPageMedia(media, dir) };
    } catch (error) {
      if (error instanceof BadRequestException) {
        return { ok: false, reason: error.message };
      }
      this.logger.warn(
        `could not store a page in run ${runId}: ${fsErrorCode(error)}`,
      );
      return {
        ok: false,
        reason: `the page could not be stored (${fsErrorCode(error)}) — publish it again`,
        failure: 'internal',
      };
    } finally {
      media.close();
    }
  }

  /**
   * The id to store under: the agent's own when it named a usable one, else a
   * fresh one nothing can collide with.
   *
   * Re-checked here rather than trusted from the reader, because this is the
   * value that becomes a directory name and the check belongs where the join
   * happens. A minted id is a bare UUID, which already matches the pattern.
   */
  private resolveId(requested: string | undefined): string {
    if (
      requested !== undefined &&
      requested.length <= MAX_ARTIFACT_ID_LENGTH &&
      ARTIFACT_ID_PATTERN.test(requested)
    ) {
      return requested;
    }
    return randomUUID();
  }

  /** The stored meta, or null when there is none or it cannot be read. */
  private readMeta(dir: string): ArtifactMeta | null {
    let raw: string;
    try {
      raw = readFileSync(join(dir, 'meta.json'), 'utf8');
    } catch {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }
      const { key, version, kind, formatFrom } = parsed as Record<
        string,
        unknown
      >;
      if (typeof key !== 'string' || key.length === 0) {
        return null;
      }
      if (!Number.isInteger(version) || (version as number) < 1) {
        return null;
      }
      const known = ArtifactKindSchema.safeParse(kind);
      return {
        key,
        version: version as number,
        ...(known.success ? { kind: known.data } : {}),
        ...(Number.isInteger(formatFrom) && (formatFrom as number) >= 1
          ? { formatFrom: formatFrom as number }
          : {}),
      };
    } catch {
      return null;
    }
  }
}

function formatOfVersion(meta: ArtifactMeta, version: number): ArtifactFormat {
  return meta.formatFrom !== undefined && version >= meta.formatFrom
    ? 'components'
    : 'legacy';
}

/** What makes two warnings the same one across versions: its rule and the tag it quotes, not its line. */
function warningKey(warning: { rule: string; snippet: string }): string {
  return `${warning.rule}\u0000${warning.snippet}`;
}

function sourceFile(version: number): string {
  return `v${version}.source.html`;
}

function picturesFile(version: number): string {
  return `v${version}.images.json`;
}

function mediaMapFile(version: number): string {
  return `v${version}.media.json`;
}

/** The file, beside an artifact's versions, its page's answers are kept in. */
const ANSWERS_FILE = 'answers.json';

const RUN_REMOVED_REASON =
  'the run was deleted while its page was being published';

/** A version's path → stored name map, written when it has entries and removed when it has none. */
function writeMapFile(
  path: string,
  entries: ReadonlyMap<string, string>,
): void {
  if (entries.size > 0) {
    writeFileSync(path, JSON.stringify(Object.fromEntries(entries)), 'utf8');
  } else {
    rmSync(path, { force: true });
  }
}

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function storedImageName(src: string): string | null {
  const prefix = `${ARTIFACT_IMAGES_DIR}/`;
  const trimmed = src.trim();
  if (!trimmed.startsWith(prefix)) {
    return null;
  }
  const name = trimmed.slice(prefix.length);
  return ARTIFACT_IMAGE_FILE.test(name) ? name : null;
}

function staleBaseReason(base: number, latest: number | null): string {
  return latest === null
    ? `the page these edits were written against is gone — publish the whole page with html`
    : `these edits were written against version ${base}, but the page is at version ${latest} now — publish the whole page with html, or send edits against version ${latest}`;
}
