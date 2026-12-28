import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';

import type { Plugin } from 'vite';

import {
  addToReleases,
  CHANGELOG_KIND_HEADING,
  CHANGELOG_KINDS,
  type ChangelogKind,
  type ChangelogRelease,
  type ChangelogSection,
  mergeSections,
  parseChangelog,
  parseFragment,
  renderChangelog,
  sortReleases,
} from '../src/shared/changelog.ts';
import { compareVersions } from '../src/shared/version.ts';

export const CHANGELOG_FILE = 'CHANGELOG.md';
export const FRAGMENTS_DIR = 'changelog/unreleased';
export const NOTES_DIR = 'changelog/releases';
export const NOTES_FILE = 'notes.md';
export const CHANGELOG_MODULE_ID = 'virtual:geniro-changelog';
/** Where a stable release's GitHub body points a note's pictures. */
export const RAW_FILES_BASE =
  'https://raw.githubusercontent.com/geniro-io/geniro-app';
export const NOTE_IMAGE_MAX_BYTES = 500 * 1024;
export const NOTE_IMAGE_TYPES = ['.png', '.jpg', '.jpeg', '.webp'] as const;

const RESOLVED_MODULE_ID = `\0${CHANGELOG_MODULE_ID}`;
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;
const BETA_TAG = /^v\d+\.\d+\.\d+-beta\.\d+$/;
const NOTE_FOLDER = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_REFERENCE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const RAW_HTML = /<\/?[A-Za-z][\w-]*(?:\s[^>]*)?\/?>|<!--/;

export interface ChangelogFragment {
  /** Repository-relative, forward slashes. */
  path: string;
  sections: ChangelogSection[];
}

export interface FragmentRelease {
  version: string;
  date: string;
}

/** The two releases a change can have shipped in: the first beta and the first stable carrying it. */
export interface ChangeReleases {
  beta: FragmentRelease | null;
  stable: FragmentRelease | null;
}

/** One hand-written release note, `changelog/releases/<YYYY-MM-DD>/notes.md`. */
export interface ReleaseNote {
  /** Repository-relative, forward slashes. */
  path: string;
  /** Repository-relative folder holding the note and its pictures. */
  folder: string;
  markdown: string;
}

function readDocument(root: string): ReturnType<typeof parseChangelog> {
  const file = join(root, CHANGELOG_FILE);
  return existsSync(file)
    ? parseChangelog(readFileSync(file, 'utf8'), CHANGELOG_FILE)
    : { preamble: '# Changelog', releases: [] };
}

export function readFragments(root: string): ChangelogFragment[] {
  const dir = join(root, FRAGMENTS_DIR);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md') && !name.startsWith('.'))
    .sort()
    .map((name) => {
      const path = `${FRAGMENTS_DIR}/${name}`;
      return {
        path,
        sections: parseFragment(readFileSync(join(dir, name), 'utf8'), path),
      };
    });
}

function git(root: string, args: string[]): string {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function commitsAdding(root: string, dir: string): Map<string, string> {
  const added = new Map<string, string>();
  let commit: string | null = null;
  const log = git(root, [
    'log',
    '--diff-filter=A',
    '--format=commit %H',
    '--name-only',
    '--',
    dir,
  ]);
  for (const line of log.split('\n')) {
    if (line.startsWith('commit ')) {
      commit = line.slice('commit '.length).trim();
    } else if (
      line.trim() !== '' &&
      commit !== null &&
      !added.has(line.trim())
    ) {
      added.set(line.trim(), commit);
    }
  }
  return added;
}

interface TaggedCommit extends FragmentRelease {
  tag: string;
  commit: string;
}

function readTags(root: string): TaggedCommit[] {
  return git(root, [
    'for-each-ref',
    '--format=%(refname:strip=2) %(objectname) %(committerdate:short) %(*objectname) %(*committerdate:short)',
    'refs/tags/v*',
  ])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [tag = '', own = '', ownDate = '', ...annotated] = line
        .split(' ')
        .filter((field) => field !== '');
      // An annotated tag has no committer date of its own.
      const [commit, date] =
        annotated.length > 0 ? [ownDate, annotated[0]!] : [own, ownDate];
      return { tag, commit, date, version: tag.slice(1) };
    });
}

function readParents(root: string): Map<string, string[]> {
  const lines = git(root, ['rev-list', '--parents', '--tags=v*']).split('\n');
  return new Map(
    lines.map((line) => {
      const [commit = '', ...parents] = line.split(' ');
      return [commit, parents];
    }),
  );
}

/** For every commit a tag of this shape carries, the lowest such tag. */
function lowestTags(
  tags: readonly TaggedCommit[],
  parents: ReadonlyMap<string, readonly string[]>,
  shape: RegExp,
): Map<string, FragmentRelease> {
  const lowest = new Map<string, FragmentRelease>();
  const ascending = tags
    .filter(({ tag }) => shape.test(tag))
    .sort((a, b) => compareVersions(a.tag, b.tag));
  for (const { commit, version, date } of ascending) {
    const pending = [commit];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (!lowest.has(next)) {
        lowest.set(next, { version, date });
        pending.push(...(parents.get(next) ?? []));
      }
    }
  }
  return lowest;
}

const NOT_RELEASED: ChangeReleases = { beta: null, stable: null };

/**
 * The releases each path under `dir` shipped in: the lowest `vX.Y.Z-beta.N`
 * and the lowest `vX.Y.Z` tag containing the commit that added it. Not tagged
 * yet, not a repository, or a git that cannot answer — both are null; this
 * never throws.
 */
export function resolveChangeReleases(
  root: string,
  paths: readonly string[],
  dir: string = FRAGMENTS_DIR,
): Map<string, ChangeReleases> {
  const resolved = new Map<string, ChangeReleases>(
    paths.map((path) => [path, NOT_RELEASED]),
  );
  try {
    const added = commitsAdding(root, dir);
    const tags = readTags(root);
    if (tags.length === 0) {
      return resolved;
    }
    // One walk of the history: a git process per fragment held the build and
    // the test runner for over a minute.
    const parents = readParents(root);
    const betas = lowestTags(tags, parents, BETA_TAG);
    const stables = lowestTags(tags, parents, RELEASE_TAG);
    for (const path of paths) {
      const commit = added.get(path);
      if (commit !== undefined) {
        resolved.set(path, {
          beta: betas.get(commit) ?? null,
          stable: stables.get(commit) ?? null,
        });
      }
    }
  } catch {
    return new Map(paths.map((path) => [path, NOT_RELEASED]));
  }
  return resolved;
}

/**
 * The stable release each fragment shipped in: the lowest `vX.Y.Z` tag
 * containing the commit that added it, pre-release tags ignored. Not yet
 * tagged, not a repository, or a git that cannot answer — the fragment is
 * unreleased (`null`); this never throws.
 */
export function resolveFragmentReleases(
  root: string,
  paths: readonly string[],
): Map<string, FragmentRelease | null> {
  return new Map(
    [...resolveChangeReleases(root, paths)].map(([path, releases]) => [
      path,
      releases.stable,
    ]),
  );
}

/** Every `changelog/releases/<YYYY-MM-DD>/notes.md`, oldest folder first. */
export function readNotes(root: string): ReleaseNote[] {
  const dir = join(root, NOTES_DIR);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => existsSync(join(dir, name, NOTES_FILE)))
    .sort()
    .map((name) => ({
      path: `${NOTES_DIR}/${name}/${NOTES_FILE}`,
      folder: `${NOTES_DIR}/${name}`,
      markdown: readFileSync(join(dir, name, NOTES_FILE), 'utf8'),
    }));
}

/** Each picture a note references, in order, as written. */
export function noteImageReferences(markdown: string): string[] {
  return [...withoutCode(markdown).matchAll(IMAGE_REFERENCE)].map(
    (match) => match[2]!,
  );
}

function withoutCode(markdown: string): string {
  return markdown
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')
    .replace(/`[^`\n]*`/g, '');
}

/** How many pictures name their address through a reference definition (`![a][r]`, `![r][]`, or `![r]` with `[r]: …`). */
function referenceStyleImages(markdown: string): number {
  const text = withoutCode(markdown);
  const labels = new Set(
    [...text.matchAll(/^ {0,3}\[([^\]]+)\]:/gm)].map((m) =>
      m[1]!.trim().toLowerCase(),
    ),
  );
  return [...text.matchAll(/!\[([^\]]*)\](?:\[([^\]]*)\])?(?!\()/g)].filter(
    (m) => m[2] !== undefined || labels.has(m[1]!.trim().toLowerCase()),
  ).length;
}

/** The repository-relative path a note's picture reference names, or null when it leaves the note's folder. */
function imagePath(note: ReleaseNote, reference: string): string | null {
  const joined = normalize(join(note.folder, reference)).split(sep).join('/');
  return joined.startsWith(`${note.folder}/`) ? joined : null;
}

/** Every reason a note cannot ship; empty when it can. */
export function checkNote(root: string, note: ReleaseNote): string[] {
  const problems: string[] = [];
  const folder = note.folder.slice(NOTES_DIR.length + 1);
  if (!NOTE_FOLDER.test(folder)) {
    problems.push(`${note.folder}: the folder must be named <YYYY-MM-DD>`);
  }
  if (note.markdown.trim() === '') {
    problems.push(`${note.path}: the note is empty`);
  }
  if (RAW_HTML.test(withoutCode(note.markdown))) {
    problems.push(`${note.path}: raw HTML is not allowed; write markdown only`);
  }
  if (referenceStyleImages(note.markdown) > 0) {
    problems.push(
      `${note.path}: write each picture inline as ![what it shows](file.png), not as a reference ([label]: address), so the check can read its address`,
    );
  }
  for (const reference of noteImageReferences(note.markdown)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(reference) || reference.startsWith('/')) {
      problems.push(
        `${note.path}: picture "${reference}" must be a file beside the note, not a remote or absolute address`,
      );
      continue;
    }
    const path = imagePath(note, reference);
    if (path === null) {
      problems.push(
        `${note.path}: picture "${reference}" must sit in the note's own folder`,
      );
      continue;
    }
    const type = extname(path).toLowerCase();
    if (!(NOTE_IMAGE_TYPES as readonly string[]).includes(type)) {
      problems.push(
        `${note.path}: picture "${reference}" must be ${NOTE_IMAGE_TYPES.join(', ')}`,
      );
      continue;
    }
    const file = join(root, path);
    if (!existsSync(file)) {
      problems.push(`${note.path}: picture "${reference}" does not exist`);
      continue;
    }
    const size = statSync(file).size;
    if (size > NOTE_IMAGE_MAX_BYTES) {
      problems.push(
        `${note.path}: picture "${reference}" is ${Math.ceil(size / 1024)} KB; the limit is ${NOTE_IMAGE_MAX_BYTES / 1024} KB`,
      );
    }
  }
  return problems;
}

function fragmentsAsReleases(
  fragments: readonly ChangelogFragment[],
  resolved: ReadonlyMap<string, ChangeReleases | FragmentRelease | null>,
): ChangelogRelease[] {
  return fragments.map((fragment) => {
    const found = resolved.get(fragment.path) ?? null;
    const releases: ChangeReleases =
      found === null
        ? NOT_RELEASED
        : 'stable' in found
          ? found
          : { beta: null, stable: found };
    if (releases.stable !== null) {
      return { ...releases.stable, sections: fragment.sections };
    }
    if (releases.beta !== null) {
      return {
        ...releases.beta,
        prerelease: true,
        sections: fragment.sections,
      };
    }
    return { version: null, date: null, sections: fragment.sections };
  });
}

/** A note's markdown with each picture named by its repository-relative path, and those paths. */
function rebasedNote(note: ReleaseNote): { notes: string; images: string[] } {
  const images: string[] = [];
  const notes = note.markdown
    .trim()
    .replace(IMAGE_REFERENCE, (whole, alt: string, reference: string) => {
      const path = imagePath(note, reference);
      if (path === null || /^[a-z][a-z0-9+.-]*:/i.test(reference)) {
        return whole;
      }
      images.push(path);
      return `![${alt}](${path})`;
    });
  return { notes, images };
}

/** Lay each note on the stable release that carries it; a note no stable carries yet goes to the unreleased group. */
function withNotes(
  releases: readonly ChangelogRelease[],
  notes: readonly ReleaseNote[],
  resolved: ReadonlyMap<string, ChangeReleases>,
): ChangelogRelease[] {
  const byVersion = new Map<string | null, ChangelogRelease>(
    releases.map((release) => [release.version, release]),
  );
  for (const note of notes) {
    const stable = resolved.get(note.path)?.stable ?? null;
    const version = stable?.version ?? null;
    const release = byVersion.get(version) ?? {
      version,
      date: stable?.date ?? null,
      sections: [],
    };
    const { notes: markdown, images } = rebasedNote(note);
    byVersion.set(version, {
      ...release,
      notes:
        release.notes === undefined
          ? markdown
          : `${release.notes}\n\n${markdown}`,
      noteImages: [...(release.noteImages ?? []), ...images],
    });
  }
  return sortReleases([...byVersion.values()]);
}

/**
 * Every release the app shows: `CHANGELOG.md`, each fragment under the release
 * that first carries it (its stable, else its beta, else not released yet),
 * and each release note on its stable. A note's pictures are named by their
 * repository-relative paths in `notes` and `noteImages`.
 */
export function loadChangelog(root: string): ChangelogRelease[] {
  const document = readDocument(root);
  const fragments = readFragments(root);
  const resolved = resolveChangeReleases(
    root,
    fragments.map((fragment) => fragment.path),
  );
  const notes = readNotes(root);
  return withNotes(
    addToReleases(document.releases, fragmentsAsReleases(fragments, resolved)),
    notes,
    resolveChangeReleases(
      root,
      notes.map((note) => note.path),
      NOTES_DIR,
    ),
  );
}

/**
 * Move every released fragment into `CHANGELOG.md` under its version and
 * delete it; unreleased fragments stay. Answers the paths it folded.
 */
export function foldChangelog(root: string): string[] {
  const document = readDocument(root);
  const fragments = readFragments(root);
  const resolved = resolveFragmentReleases(
    root,
    fragments.map((fragment) => fragment.path),
  );
  const released = fragments.filter(
    (fragment) => resolved.get(fragment.path) != null,
  );
  if (released.length === 0) {
    return [];
  }
  const releases = addToReleases(
    document.releases,
    fragmentsAsReleases(released, resolved),
  );
  writeFileSync(
    join(root, CHANGELOG_FILE),
    renderChangelog({ preamble: document.preamble, releases }),
  );
  for (const fragment of released) {
    rmSync(join(root, fragment.path));
  }
  return released.map((fragment) => fragment.path);
}

/**
 * Parse `CHANGELOG.md`, every fragment and every release note; throws on the
 * first malformed line, or with every problem of the notes.
 */
export function checkChangelog(root: string): {
  releases: number;
  fragments: number;
  notes: number;
} {
  const releases = readDocument(root).releases.length;
  const fragments = readFragments(root).length;
  const notes = readNotes(root);
  const problems = notes.flatMap((note) => checkNote(root, note));
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  return { releases, fragments, notes: notes.length };
}

interface ChangeLine {
  kind: ChangelogKind;
  text: string;
  description?: string;
  /** The pull request whose squash commit added the fragment, when its subject names one. */
  pullRequest: number | null;
  path: string;
}

function pullRequestOf(
  root: string,
  commit: string | undefined,
): number | null {
  if (commit === undefined) {
    return null;
  }
  try {
    const subject = git(root, ['log', '-1', '--format=%s', commit]);
    const match = /\(#(\d+)\)\s*$/.exec(subject.trim());
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

/** Every change no stable release carries yet, by kind, each with the pull request that added it. */
export function unreleasedChanges(root: string): ChangeLine[] {
  const fragments = readFragments(root);
  const resolved = resolveChangeReleases(
    root,
    fragments.map((fragment) => fragment.path),
  );
  let added = new Map<string, string>();
  try {
    added = commitsAdding(root, FRAGMENTS_DIR);
  } catch {
    added = new Map();
  }
  const lines = fragments
    .filter((fragment) => resolved.get(fragment.path)?.stable == null)
    .flatMap((fragment) => {
      const pullRequest = pullRequestOf(root, added.get(fragment.path));
      return fragment.sections.flatMap((section) =>
        section.entries.map((entry) => ({
          kind: section.kind,
          ...entry,
          pullRequest,
          path: fragment.path,
        })),
      );
    });
  return CHANGELOG_KINDS.flatMap((kind) =>
    lines.filter((line) => line.kind === kind),
  );
}

/** `pnpm changelog:changes`: what the next stable release would carry, for drafting its note. */
export function renderUnreleasedChanges(lines: readonly ChangeLine[]): string {
  if (lines.length === 0) {
    return 'Every change is in a stable release already.';
  }
  const out = [`${lines.length} change(s) not in a stable release yet:`, ''];
  for (const kind of CHANGELOG_KINDS) {
    const ofKind = lines.filter((line) => line.kind === kind);
    if (ofKind.length === 0) {
      continue;
    }
    out.push(`### ${CHANGELOG_KIND_HEADING[kind]} (${ofKind.length})`, '');
    for (const line of ofKind) {
      const source =
        line.pullRequest === null
          ? line.path
          : `#${line.pullRequest}, ${line.path}`;
      out.push(`- ${line.text} — ${source}`);
      if (line.description !== undefined) {
        out.push(`  ${line.description}`);
      }
    }
    out.push('');
  }
  return out.join('\n').trimEnd();
}

function entryLines(section: ChangelogSection): string[] {
  const lines = section.entries.flatMap((entry) =>
    entry.description === undefined
      ? [`- ${entry.text}`]
      : [`- ${entry.text}`, '', `  ${entry.description}`, ''],
  );
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

/**
 * The GitHub release body for `tag`, the same text the app shows. A stable:
 * its note, pictures pointed at the files at that tag, then "All changes" with
 * one folded list per kind. A beta: the changes this beta carries first, by
 * kind. Internal changes are left out of both, as the app leaves them out.
 */
export function releaseBody(root: string, tag: string): string {
  const version = tag.replace(/^v/, '');
  const beta = BETA_TAG.test(tag);
  if (!beta && !RELEASE_TAG.test(tag)) {
    throw new Error(`"${tag}" is not a vX.Y.Z or vX.Y.Z-beta.N tag`);
  }
  const fragments = readFragments(root);
  const resolved = resolveChangeReleases(
    root,
    fragments.map((fragment) => fragment.path),
  );
  const carried = fragments.filter((fragment) => {
    const releases = resolved.get(fragment.path) ?? NOT_RELEASED;
    const release = beta ? releases.beta : releases.stable;
    return release?.version === version;
  });
  const sections = mergeSections(
    [],
    carried.flatMap((fragment) => fragment.sections),
  ).filter((section) => section.kind !== 'internal');
  const out: string[] = [];
  if (beta) {
    out.push(`Beta ${version}. Changes in this beta:`, '');
    for (const section of sections) {
      out.push(`### ${CHANGELOG_KIND_HEADING[section.kind]}`, '');
      out.push(...entryLines(section), '');
    }
    if (sections.length === 0) {
      out.push('No user-facing changes.');
    }
    return `${out.join('\n').trimEnd()}\n`;
  }
  const notes = readNotes(root);
  const noteReleases = resolveChangeReleases(
    root,
    notes.map((note) => note.path),
    NOTES_DIR,
  );
  for (const note of notes) {
    if (noteReleases.get(note.path)?.stable?.version !== version) {
      continue;
    }
    const { notes: markdown } = rebasedNote(note);
    out.push(
      markdown.replace(IMAGE_REFERENCE, (_whole, alt: string, path: string) =>
        path.startsWith(`${NOTES_DIR}/`)
          ? `![${alt}](${RAW_FILES_BASE}/${tag}/${path})`
          : _whole,
      ),
      '',
    );
  }
  out.push(`## All changes in ${version}`, '');
  for (const section of sections) {
    const count = section.entries.length;
    out.push(
      `<details><summary>${CHANGELOG_KIND_HEADING[section.kind]} (${count})</summary>`,
      '',
      ...entryLines(section),
      '',
      '</details>',
      '',
    );
  }
  if (sections.length === 0) {
    out.push('No user-facing changes.');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

/**
 * The renderer's module source: the releases as data, each note's pictures
 * imported as assets so the build bundles them (served as `'self'`, offline)
 * and the note names them by the URL the bundle gives them.
 */
export function changelogModule(
  root: string,
  releases: readonly ChangelogRelease[],
): string {
  const imports: string[] = [];
  const identOf = new Map<string, string>();
  const ident = (path: string): string => {
    let name = identOf.get(path);
    if (name === undefined) {
      name = `noteImage${identOf.size}`;
      identOf.set(path, name);
      imports.push(
        `import ${name} from ${JSON.stringify(join(root, path).split(sep).join('/'))};`,
      );
    }
    return name;
  };
  const items = releases.map((release) => {
    if (release.notes === undefined || !release.noteImages?.length) {
      return JSON.stringify(release);
    }
    const { notes, noteImages, ...rest } = release;
    const paths = [...new Set(noteImages)];
    const pieces: string[] = [];
    let text = notes;
    for (;;) {
      const at = paths
        .map((path) => ({ path, index: text.indexOf(`](${path})`) }))
        .filter((hit) => hit.index >= 0)
        .sort((a, b) => a.index - b.index)[0];
      if (at === undefined) {
        pieces.push(JSON.stringify(text));
        break;
      }
      pieces.push(
        JSON.stringify(`${text.slice(0, at.index + 2)}<`),
        ident(at.path),
        JSON.stringify('>'),
      );
      text = text.slice(at.index + 2 + at.path.length);
    }
    return `Object.assign(${JSON.stringify(rest)}, { notes: [${pieces.join(', ')}].join(''), noteImages: [${paths.map(ident).join(', ')}] })`;
  });
  return `${imports.join('\n')}\nexport default [${items.join(',\n')}];\n`;
}

/** Serves the parsed changelog to the renderer as `virtual:geniro-changelog`. */
export function changelogPlugin(root: string): Plugin {
  return {
    name: 'geniro-changelog',
    resolveId(id) {
      return id === CHANGELOG_MODULE_ID ? RESOLVED_MODULE_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_MODULE_ID) {
        return null;
      }
      this.addWatchFile(join(root, CHANGELOG_FILE));
      for (const fragment of readFragments(root)) {
        this.addWatchFile(join(root, fragment.path));
      }
      for (const note of readNotes(root)) {
        this.addWatchFile(join(root, note.path));
      }
      return changelogModule(root, loadChangelog(root));
    },
  };
}
