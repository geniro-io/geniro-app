import {
  FILE_HEADERS_ONLY,
  formatPatch,
  type StructuredPatch,
  structuredPatch,
} from 'diff';

const DIFF_CONTEXT = 3;

/** A diff of two whole bodies may hold the event loop; past this it gives up. */
const DIFF_TIMEOUT_MS = 1500;

/** The same for the figures of one version among a whole history. */
const FIGURES_TIMEOUT_MS = 200;

/** The text of one version as a review reads it. */
export interface KnowledgeVersionText {
  title: string;
  whenToRead: string;
  body: string;
}

function versionText(version: KnowledgeVersionText | null): string {
  return version === null
    ? ''
    : `# ${version.title}\n\nWhen to read: ${version.whenToRead}\n\n${version.body}\n`;
}

function patchOf(
  handle: string,
  base: KnowledgeVersionText | null,
  next: KnowledgeVersionText,
  timeout: number,
): StructuredPatch | undefined {
  const file = `${handle}.md`;
  return structuredPatch(
    `a/${file}`,
    `b/${file}`,
    versionText(base),
    versionText(next),
    undefined,
    undefined,
    { context: DIFF_CONTEXT, timeout },
  );
}

/** The added and removed lines from `base` to `next`; null when they take too long to compare. */
export function knowledgeDiffFigures(
  handle: string,
  base: KnowledgeVersionText | null,
  next: KnowledgeVersionText,
): { added: number; removed: number } | null {
  const patch = patchOf(handle, base, next, FIGURES_TIMEOUT_MS);
  if (!patch) {
    return null;
  }
  const lines = patch.hunks.flatMap((hunk) => hunk.lines);
  return {
    added: lines.filter((line) => line.startsWith('+')).length,
    removed: lines.filter((line) => line.startsWith('-')).length,
  };
}

/**
 * The unified diff from `base` to `next`. Empty when they are the same, and
 * when two very different long texts take too long to compare: the review
 * screen then shows the proposed text whole.
 */
export function knowledgeDiff(
  handle: string,
  base: KnowledgeVersionText | null,
  next: KnowledgeVersionText,
): string {
  const patch = patchOf(handle, base, next, DIFF_TIMEOUT_MS);
  return !patch || patch.hunks.length === 0
    ? ''
    : formatPatch(patch, FILE_HEADERS_ONLY).trimEnd();
}

type KnowledgeExportable = KnowledgeVersionText & {
  handle: string;
  rev: number;
};

/** One document as Markdown a person can keep. */
function documentMarkdown(document: KnowledgeExportable): string {
  return [
    `# ${document.title}`,
    `> When to read: ${document.whenToRead}`,
    `> Handle: \`${document.handle}\` · rev ${document.rev}`,
    document.body,
  ].join('\n\n');
}

export function knowledgeExportMarkdown(
  documents: readonly KnowledgeExportable[],
): string {
  return `${documents.map(documentMarkdown).join('\n\n---\n\n')}\n`;
}
