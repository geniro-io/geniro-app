/**
 * The release feed — what versions exist, and which files carry them.
 *
 * This half only READS github.com. Deciding whether a release is worth taking
 * is `update-service.ts`, and swapping the bundle is `update-installer.ts`;
 * keeping the network shape here means the service can be driven in a spec
 * with a hand-written release and no fetch at all.
 *
 * The app is signed with Geniro's own self-signed certificate and is NOT
 * notarized (no Apple Developer ID), so Gatekeeper has no verdict it will act
 * on: the cask and install script strip quarantine, and nothing between the
 * release that was built and the code about to execute as the user is checked
 * by the system. What replaces it is the install script's own sequence, moved
 * into the app: resolve the release, download the zip, verify it against the
 * published checksum, swap the bundle. The checksum is not belt-and-braces
 * there — it is the ONLY thing standing between a tampered download and an
 * executing app.
 *
 * electron-updater stays out for the same reason it always did, minus one
 * argument that has since expired. Its macOS path is Squirrel.Mac, which
 * validates a downloaded bundle against the RUNNING app's designated
 * requirement; that used to be an ad-hoc `cdhash` no later build could ever
 * match, and since the release certificate landed (`scripts/build-mac.mjs`) it
 * is a stable expression naming that certificate — so the blocker is now a
 * choice rather than an impossibility. What is left is that this path already
 * exists, verifies its own downloads, and handles the cases Squirrel does not
 * know about here (a translocated or read-only install → `brew upgrade`).
 */

import type { UpdateChannel } from '../shared/contracts';
import {
  compareVersions,
  isNewerVersion,
  isPrerelease,
  normalizeVersion,
} from '../shared/version';
import { DownloadHttpError, fetchText, parseChecksums } from './download';

/**
 * The release LIST, not `/releases/latest`.
 *
 * "Latest" and "latest one this app can install" are not the same release, and
 * the gap is a normal part of every release rather than a malfunction: the
 * workflow publishes the release seconds after the tag is cut and only then
 * starts the macOS build that attaches the archive. Measured on the v1.48.4
 * run — the release existed 14s in, the archive landed ~4 minutes later — and
 * for those four minutes `/releases/latest` answered with a release carrying
 * no assets at all. The app polls every 5 minutes, so it reliably looked
 * inside that window and told the user, in red, that it could not update.
 *
 * Reading the list is what lets the check see PAST a release it cannot use —
 * to the one before it, which it can. A hundred rather than ten: betas are
 * pre-releases on the same feed, and an app reading only the newest ten would
 * find no stable at all once ten betas stood above it. It costs the same single request against
 * the same 60/hour unauthenticated budget, which every anonymous caller behind
 * one public address shares; see {@link stableFromFiles} and
 * {@link betaFromFiles} for when it is spent.
 */
const RELEASES_API =
  'https://api.github.com/repos/geniro-io/geniro-app/releases?per_page=100';
/** Release files, which GitHub serves outside the API's request limit. */
const RELEASE_FILES = 'https://github.com/geniro-io/geniro-app/releases';
/** GitHub's own feed of the newest tags, outside the API's limit too. */
const TAG_FEED = `${RELEASE_FILES}.atom`;
const TAG_FEED_ID = /<id>tag:github\.com,2008:Repository\/\d+\/(v[^<]+)<\/id>/g;
const CHECKSUMS_NAME = 'SHA256SUMS.txt';
/** What every stable release publishes about the betas it contains (`scripts/release/release-json.mjs`). */
const RELEASE_JSON_NAME = 'release.json';
/** How many stables newer than a running beta are asked whether they contain it. */
const MAX_CONTAINMENT_READS = 5;
const TAGGED_CHECKSUMS = new RegExp(
  `^${RELEASE_FILES.replace(/\./g, '\\.')}/download/v(\\d+\\.\\d+\\.\\d+)/${CHECKSUMS_NAME.replace('.', '\\.')}$`,
);
/**
 * The feed is a metadata call on a fast API; the DOWNLOAD sets its own (much
 * longer) budget. 10s rather than 5 because this now runs unattended on a
 * timer, where a slow network should be retried at the next tick rather than
 * reported as a failed check.
 */
const CHECK_TIMEOUT_MS = 10_000;

function feedFailure(err: unknown): string {
  if (err instanceof Error && err.name === 'TimeoutError') {
    return `GitHub did not answer within ${CHECK_TIMEOUT_MS / 1000}s`;
  }
  return err instanceof Error ? err.message : String(err);
}

/** One downloadable file on a release. */
export interface ReleaseAsset {
  name: string;
  url: string;
  /** Bytes, as the feed declares them; null when it does not. */
  size: number | null;
}

/** The latest published release, reduced to what an update needs. */
export interface LatestRelease {
  /** Normalized `1.2.3` — the tag's leading `v` is dropped. */
  version: string;
  /** The macOS app archive (`*-mac.zip`); this is what gets swapped in. */
  zip: ReleaseAsset;
  /**
   * `SHA256SUMS.txt`. Absent on releases cut before the app could update
   * itself — which the installer treats as a refusal, not a warning.
   */
  checksums: ReleaseAsset | null;
}

export type ReleaseLookup =
  | {
      ok: true;
      /**
       * The newest release this app may install: null when every release newer
       * than it is a stable that does not contain the beta it runs.
       */
      release: LatestRelease | null;
      /**
       * The newest version the feed PUBLISHES, installable or not.
       *
       * Not the same question as {@link release}, and the difference is the
       * whole reason this exists: publishing a release and uploading its macOS
       * archive are two steps, so between them the newest tag carries nothing
       * to install. The caller offering only `release` then had no way to tell
       * "you are on the latest" apart from "the latest is not downloadable
       * yet", and said the first about both — REPORTED as "terminal not saying
       * truth, there is a new version".
       *
       * Null only for a feed with no usable tag at all.
       */
      published: string | null;
      /**
       * Set when this app runs a beta on the Stable channel and no stable
       * release contains it — see {@link UpdateState.heldBeta}.
       */
      heldBeta?: { latestStable: string | null } | null;
    }
  | { ok: false; error: string; cause?: unknown };

/** Which releases a check may offer, and to which running version. */
export interface ReleaseQuery {
  channel: UpdateChannel;
  current: string;
}

/** One entry of the GitHub release feed's `assets` array, as far as we read it. */
function readAsset(value: unknown): ReleaseAsset | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const {
    name,
    browser_download_url: url,
    size,
  } = value as {
    name?: unknown;
    browser_download_url?: unknown;
    size?: unknown;
  };
  return typeof name === 'string' && typeof url === 'string'
    ? {
        name,
        url,
        size: typeof size === 'number' && Number.isFinite(size) ? size : null,
      }
    : null;
}

/** One published release of the feed, as far as the channel rule reads it. */
interface FeedRelease {
  /** Normalized, pre-release kept: `1.449.0-beta.2`. */
  version: string;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

/**
 * A release this app would CONSIDER — published (not a draft) with a readable
 * tag — whether or not anything on it can be installed. A pre-release is told
 * by its flag or its version, so a beta never passes for a stable on either.
 */
function readFeedRelease(value: unknown): FeedRelease | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const {
    tag_name: tag,
    draft,
    prerelease,
    assets: rawAssets,
  } = value as {
    tag_name?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    assets?: unknown;
  };
  if (draft === true || typeof tag !== 'string') {
    return null;
  }
  const version = normalizeVersion(tag);
  if (version === null) {
    return null;
  }
  return {
    version,
    prerelease: prerelease === true || isPrerelease(version),
    assets: Array.isArray(rawAssets)
      ? rawAssets.map(readAsset).filter((a): a is ReleaseAsset => a !== null)
      : [],
  };
}

/**
 * The release reduced to what an update needs, or null when it carries no
 * macOS archive — the one way a published release is unusable that means
 * "come back in a minute", since the archive is uploaded after the tag.
 */
function installable(release: FeedRelease): LatestRelease | null {
  const zip = release.assets.find((a) => a.name.endsWith('-mac.zip'));
  if (!zip) {
    return null;
  }
  return {
    version: release.version,
    zip,
    checksums: release.assets.find((a) => a.name === CHECKSUMS_NAME) ?? null,
  };
}

/** A file of a release; null when the release has none by that name, and a throw when that cannot be told. */
async function readReleaseFile(url: string): Promise<string | null> {
  try {
    return await fetchText(url, AbortSignal.timeout(CHECK_TIMEOUT_MS));
  } catch (err) {
    if (err instanceof DownloadHttpError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

/** The highest beta a stable release contains, read off its `release.json`; null when it contains none, and a throw when that cannot be told. */
async function containedBeta(url: string): Promise<string | null> {
  const text = await readReleaseFile(url);
  if (text === null) {
    return null;
  }
  const contains = (JSON.parse(text) as { containsBeta?: unknown } | null)
    ?.containsBeta;
  const version =
    typeof contains === 'string' ? normalizeVersion(contains) : null;
  if (version === null && contains !== null) {
    throw new Error(`${url} does not say which beta it contains`);
  }
  return version;
}

/**
 * Whether a stable release may replace the beta this app runs. A stable cut on
 * main can carry a beta's number or a higher one without holding the beta's
 * changes (a hotfix beside develop), so only a stable whose `release.json`
 * names a contained beta at or above the running one is taken. Throws when that
 * file cannot be read: "not contained" would pass for "nothing newer".
 */
async function containsRunningBeta(
  releaseJsonUrl: string | null,
  current: string,
): Promise<boolean> {
  if (releaseJsonUrl === null) {
    return false;
  }
  const contains = await containedBeta(releaseJsonUrl);
  return contains !== null && compareVersions(contains, current) >= 0;
}

/** A release read off its own checksum file; null when it published none. */
async function releaseFromChecksums(
  version: string,
): Promise<LatestRelease | null> {
  const folder = `${RELEASE_FILES}/download/v${version}/`;
  const url = `${folder}${CHECKSUMS_NAME}`;
  const text = await readReleaseFile(url);
  if (text === null) {
    return null;
  }
  const zip = [...parseChecksums(text).keys()].find(
    (name) => name.includes(`-${version}-`) && name.endsWith('-mac.zip'),
  );
  if (zip === undefined) {
    throw new Error(`${url} names no macOS archive`);
  }
  return {
    version,
    zip: { name: zip, url: `${folder}${zip}`, size: null },
    checksums: { name: CHECKSUMS_NAME, url, size: null },
  };
}

/** Whether the app may move to this newer release: any, but for a stable that does not contain the beta it runs. */
async function mayReplace(version: string, current: string): Promise<boolean> {
  return (
    !isPrerelease(current) ||
    isPrerelease(version) ||
    (await containsRunningBeta(
      `${RELEASE_FILES}/download/v${version}/${RELEASE_JSON_NAME}`,
      current,
    ))
  );
}

interface FilesAnswer {
  version: string;
  release: LatestRelease | null;
}

/**
 * The latest stable without the API: the redirect of `latest/download` names
 * the version. `release` is null when this app runs a beta that stable is newer
 * than but does not contain; the whole answer is null when it cannot be read.
 */
async function stableFromFiles(current: string): Promise<FilesAnswer | null> {
  const redirect = await fetch(
    `${RELEASE_FILES}/latest/download/${CHECKSUMS_NAME}`,
    {
      redirect: 'manual',
      headers: { 'User-Agent': 'geniro-app' },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    },
  );
  const version = TAGGED_CHECKSUMS.exec(
    redirect.headers.get('location') ?? '',
  )?.[1];
  if (version === undefined) {
    return null;
  }
  if (
    isNewerVersion(version, current) &&
    !(await mayReplace(version, current))
  ) {
    return { version, release: null };
  }
  const release = await releaseFromChecksums(version);
  return release === null ? null : { version, release };
}

/**
 * The newest release Beta may take without the API. The feed also lists tags
 * whose release is a draft or was deleted, so only a version whose files answer
 * counts. Null when the feed ends before a version this app already has: what
 * lies past it is not known.
 */
async function betaFromFiles(current: string): Promise<FilesAnswer | null> {
  const feed = await fetchText(TAG_FEED, AbortSignal.timeout(CHECK_TIMEOUT_MS));
  const versions = [...feed.matchAll(TAG_FEED_ID)]
    .map((match) => normalizeVersion(match[1]!))
    .filter((version) => version !== null)
    .sort((a, b) => compareVersions(b, a));
  for (const version of versions) {
    if (!isNewerVersion(version, current)) {
      return { version, release: null };
    }
    if (await mayReplace(version, current)) {
      const release = await releaseFromChecksums(version);
      if (release !== null) {
        return { version, release };
      }
    }
  }
  return null;
}

/** What the release files on github.com say, for when the API refuses; null when they cannot be read. */
async function latestFromFiles({
  channel,
  current,
}: ReleaseQuery): Promise<FilesAnswer | null> {
  try {
    return await (channel === 'beta'
      ? betaFromFiles(current)
      : stableFromFiles(current));
  } catch {
    return null;
  }
}

/** The held state: a beta on the Stable channel with no stable to move to. */
function heldOn(
  channel: UpdateChannel,
  current: string,
  release: LatestRelease | null,
  latestStable: string | null,
): { latestStable: string | null } | null {
  return isPrerelease(current) &&
    channel === 'stable' &&
    (release === null || !isNewerVersion(release.version, current))
    ? { latestStable }
    : null;
}

function newestFirst<T extends { version: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareVersions(b.version, a.version));
}

/** What GitHub says of the limit it refused on, for the failure's line. */
function rateLimitOf(res: Response): string {
  const remaining = res.headers?.get('x-ratelimit-remaining') ?? null;
  const reset = Number(res.headers?.get('x-ratelimit-reset') ?? Number.NaN);
  if (remaining === null || !Number.isFinite(reset)) {
    return '';
  }
  const at = new Date(reset * 1000).toISOString().replace('.000Z', 'Z');
  return ` (x-ratelimit-remaining ${remaining}, reset ${at})`;
}

/**
 * The newest release this app can actually install on its channel, or why
 * there is none.
 *
 * Stable reads published non-pre-releases; Beta reads betas and stables alike.
 * "Newest" is decided by comparing VERSIONS (semver, a beta before its own
 * release) rather than by trusting the feed's order, which is by tag date —
 * the same rule {@link isNewerVersion} applies, so the release offered here and
 * the decision to offer it cannot disagree. An app running a beta, on either
 * channel, takes a stable only when that stable contains its beta; on Stable it
 * otherwise stays where it is ({@link ReleaseLookup} `heldBeta`).
 */
export async function fetchLatestRelease({
  channel,
  current,
}: ReleaseQuery): Promise<ReleaseLookup> {
  let res: Response;
  try {
    // GitHub's REST API requires a User-Agent.
    res = await fetch(RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'geniro-app',
      },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, error: feedFailure(err), cause: err };
  }
  const runningBeta = isPrerelease(current);
  if (!res.ok) {
    if (res.status === 403 || res.status === 429) {
      const latest = await latestFromFiles({ channel, current });
      if (latest !== null) {
        return {
          ok: true,
          release: latest.release,
          published: latest.version,
          heldBeta: heldOn(channel, current, latest.release, latest.version),
        };
      }
    }
    const error = `release feed returned HTTP ${res.status}${rateLimitOf(res)}`;
    return {
      ok: false,
      error,
      cause: Object.assign(new Error(error), { status: res.status }),
    };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    return { ok: false, error: feedFailure(err), cause: err };
  }
  if (!Array.isArray(body)) {
    return { ok: false, error: 'could not read the release feed' };
  }

  const feed = newestFirst(
    body
      .map(readFeedRelease)
      .filter((r): r is FeedRelease => r !== null)
      .filter((r) => channel === 'beta' || !r.prerelease),
  );
  const latestStable = feed.find((r) => !r.prerelease)?.version ?? null;

  // Every stable newer than a running beta is held until its release.json says
  // it contains the beta; one that does not is passed over on both questions
  // below, so it is neither offered nor reported as pending.
  const passedOver = new Set<string>();
  let unread: unknown = null;
  let reads = 0;
  for (const release of feed) {
    if (
      !runningBeta ||
      release.prerelease ||
      !isNewerVersion(release.version, current)
    ) {
      continue;
    }
    const url =
      release.assets.find((a) => a.name === RELEASE_JSON_NAME)?.url ?? null;
    const contained =
      reads < MAX_CONTAINMENT_READS &&
      (await containsRunningBeta(url, current).catch((err: unknown) => {
        unread ??= err;
        return false;
      }));
    if (url !== null) {
      reads += 1;
    }
    if (!contained) {
      passedOver.add(release.version);
    }
  }
  const candidates = feed.filter((r) => !passedOver.has(r.version));

  // Both questions, off the same page: what is the newest tag, and what is the
  // newest tag this app can actually install. They differ for exactly as long
  // as a release's macOS archive takes to upload.
  const published = candidates[0]?.version ?? null;
  const installables = feed
    .map(installable)
    .filter((r): r is LatestRelease => r !== null);
  if (installables.length === 0) {
    // Every release in the page is a draft, off this channel, or carries no app
    // archive. Named rather than reported as "no update", which would leave a
    // user on an old version with nothing to act on. The tag is named when
    // there is one: "no release carries an archive" and "v0.2.0's archive is
    // still uploading" send the user to different places, and only the second
    // is worth waiting out.
    return {
      ok: false,
      error:
        published === null
          ? 'no published release carries a macOS archive'
          : `Geniro ${published} is published, but carries no macOS archive`,
    };
  }
  const release = installables.find((r) => !passedOver.has(r.version)) ?? null;
  if (
    unread !== null &&
    (release === null || !isNewerVersion(release.version, current))
  ) {
    return { ok: false, error: feedFailure(unread), cause: unread };
  }
  return {
    ok: true,
    release,
    published,
    heldBeta: heldOn(channel, current, release, latestStable),
  };
}
