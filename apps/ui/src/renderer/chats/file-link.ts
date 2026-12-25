import { localPathOf, namesPicture } from './markdown-paths';
import { pathToOpen } from './use-show-in-finder';

/** Where a link wants its file shown: in the app's viewer, in Finder, or by its type. */
export type FileLinkIntent = 'open' | 'reveal' | 'auto';

/** A link to a local file: its path and where it wants to be shown. */
export interface FileLink {
  path: string;
  intent: FileLinkIntent;
}

/** What a file is, by its name: what the viewer draws and which icon it wears. */
export type FileKind =
  | 'markdown'
  | 'text'
  | 'code'
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'binary'
  | 'folder'
  | 'unknown';

/**
 * The two prefixes an agent writes before a path to choose for itself:
 * `open:` for the app's viewer, `reveal:` for Finder (TWIN: the preamble's
 * file-link sentence, `GENIRO_UI_PREAMBLE` in the daemon's
 * `agent-instructions.ts`, and the board tools' `FILE_LINK_HINT`).
 */
const INTENT_PREFIXES: readonly [string, FileLinkIntent][] = [
  ['open:', 'open'],
  ['reveal:', 'reveal'],
];

/** The local file or folder a link's address names, or null when it names none. */
export function localPathOfHref(href: string | undefined): string | null {
  if (href === undefined || !href.startsWith('/') || href.startsWith('//')) {
    return null;
  }
  return pathToOpen(localPathOf(href));
}

/** The local file a link's address names, with the prefix it chose, or null for any other address. */
export function fileLinkOf(href: string | undefined): FileLink | null {
  if (href === undefined) {
    return null;
  }
  const prefixed = INTENT_PREFIXES.find(([prefix]) =>
    href.toLowerCase().startsWith(prefix),
  );
  const path = localPathOfHref(
    prefixed === undefined ? href : href.slice(prefixed[0].length),
  );
  return path === null
    ? null
    : { path, intent: prefixed === undefined ? 'auto' : prefixed[1] };
}

/** Whether an address is one of the agent's prefixed file links, which the markdown sanitizer would blank. */
export function isPrefixedFileLink(url: string): boolean {
  const lower = url.toLowerCase();
  return INTENT_PREFIXES.some(
    ([prefix]) =>
      lower.startsWith(`${prefix}/`) && !lower.startsWith(`${prefix}//`),
  );
}

const MARKDOWN = new Set(['md', 'markdown', 'mdx']);
const TEXT = new Set([
  'txt',
  'text',
  'log',
  'out',
  'err',
  'csv',
  'tsv',
  'rst',
  'adoc',
  'org',
  'tex',
  'lock',
  'env',
  'properties',
  'conf',
  'cfg',
  'ini',
  'toml',
  'srt',
]);
const CODE = new Set([
  'json',
  'jsonc',
  'json5',
  'jsonl',
  'ndjson',
  'yaml',
  'yml',
  'xml',
  'html',
  'htm',
  'svg',
  'css',
  'scss',
  'less',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'swift',
  'c',
  'h',
  'cc',
  'cpp',
  'hpp',
  'm',
  'mm',
  'cs',
  'php',
  'lua',
  'pl',
  'r',
  'scala',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'sql',
  'graphql',
  'gql',
  'proto',
  'vue',
  'svelte',
  'astro',
  'diff',
  'patch',
  'dockerfile',
  'tf',
  'hcl',
  'gradle',
  'cmake',
  'mk',
  'nix',
  'zig',
  'dart',
  'ex',
  'exs',
  'erl',
  'hs',
  'clj',
  'elm',
  'vim',
  'plist',
  'xcconfig',
  'entitlements',
  'ipynb',
]);
const VIDEO = new Set(['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'wmv']);
const AUDIO = new Set([
  'mp3',
  'wav',
  'm4a',
  'aac',
  'flac',
  'ogg',
  'opus',
  'aiff',
]);
const ARCHIVE = new Set([
  'zip',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'zst',
  '7z',
  'rar',
  'dmg',
  'pkg',
  'iso',
  'jar',
  'war',
  'whl',
  'tbz',
  'txz',
]);
const BINARY = new Set([
  'pdf',
  'exe',
  'bin',
  'dylib',
  'so',
  'a',
  'o',
  'node',
  'wasm',
  'class',
  'pyc',
  'db',
  'sqlite',
  'sqlite3',
  'app',
  'framework',
  'bundle',
  'xlsx',
  'xls',
  'docx',
  'doc',
  'pptx',
  'ppt',
  'key',
  'numbers',
  'pages',
  'psd',
  'sketch',
  'fig',
  'ttf',
  'otf',
  'woff',
  'woff2',
  'ico',
  'icns',
  'heic',
  'tiff',
  'tif',
  'bmp',
  'avif',
  'pem',
  'p12',
  'pfx',
  'der',
]);
/** Names with no extension that are text by convention. */
const TEXT_NAMES = new Set([
  'makefile',
  'dockerfile',
  'readme',
  'license',
  'licence',
  'changelog',
  'authors',
  'notice',
  'gemfile',
  'procfile',
  'rakefile',
  'brewfile',
  'podfile',
  'vagrantfile',
  'jenkinsfile',
  'codeowners',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  '.npmrc',
  '.nvmrc',
  '.env',
  '.prettierrc',
  '.eslintrc',
  '.zshrc',
  '.bashrc',
  '.profile',
]);

/**
 * What a file is, by its name alone: a path ending in a slash is a folder, a
 * name with no extension (not one of the text names) is most often a folder
 * too, and an extension no list names is `unknown` — the viewer finds out.
 */
export function fileKindOf(path: string): FileKind {
  if (path.endsWith('/')) {
    return 'folder';
  }
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (TEXT_NAMES.has(name) || name.startsWith('.env')) {
    return 'text';
  }
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return 'folder';
  }
  const extension = name.slice(dot + 1);
  if (MARKDOWN.has(extension)) {
    return 'markdown';
  }
  if (CODE.has(extension)) {
    return 'code';
  }
  if (TEXT.has(extension)) {
    return 'text';
  }
  if (namesPicture(path)) {
    return 'image';
  }
  if (VIDEO.has(extension)) {
    return 'video';
  }
  if (AUDIO.has(extension)) {
    return 'audio';
  }
  if (ARCHIVE.has(extension)) {
    return 'archive';
  }
  if (BINARY.has(extension)) {
    return 'binary';
  }
  return 'unknown';
}

/**
 * Whether a link's own words do not say what its path is: a plain link to a
 * name with no extension (`/etc/shells`, `bin/foo`, `id_rsa`) reads as a folder
 * by its name, yet is as often a file. Only the path itself tells, so a click
 * reads it first.
 */
export function needsContentProbe(link: FileLink): boolean {
  return (
    link.intent === 'auto' &&
    !link.path.endsWith('/') &&
    fileKindOf(link.path) === 'folder'
  );
}

const OPENS_IN_APP: ReadonlySet<FileKind> = new Set<FileKind>([
  'markdown',
  'text',
  'code',
  'image',
  'unknown',
]);

/**
 * Whether a click shows the file in the app's viewer rather than in Finder:
 * the link's own prefix when it has one, else the file's kind. A file of no
 * known kind goes to the viewer, which reads whether it is text.
 */
export function opensInApp(link: FileLink): boolean {
  if (link.intent !== 'auto') {
    return link.intent === 'open';
  }
  return OPENS_IN_APP.has(fileKindOf(link.path));
}
