import { positiveCount } from '../../../../utils/tool-arg-synonyms';
import {
  ARTIFACT_ID_PATTERN,
  type ArtifactEdit,
  ArtifactKindSchema,
  type ArtifactPatch,
  type HostArtifact,
  type HostArtifactOutcome,
  MAX_ARTIFACT_ID_LENGTH,
  MAX_ARTIFACT_SUMMARY_LENGTH,
  MAX_ARTIFACT_TITLE_LENGTH,
  type PublishedArtifactMarkup,
} from '../../../agents/chat.types';
import type { ArtifactPreviewOutcome } from '../../../agents/services/artifact-preview.service';
import {
  type ContrastFinding,
  type PreviewShot,
  UNREADABLE_CONTRAST,
  type UnscoredTexts,
} from '../../../browser/browser.types';
import type { AgentShareOutcome } from '../../../shares/shares.types';

/** Trim to a cap without inventing content; an absent value stays absent. */
function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

/**
 * The caller's `artifact_id` as a slug, or null when it named none or named
 * something unusable.
 *
 * NORMALIZED rather than rejected, because the id is how an agent revises its
 * own page and the commonest near-misses are cosmetic — `Migration Plan` and
 * `migration_plan` are both plainly meant as a name, and refusing them would
 * answer a revision with "malformed" and leave the agent publishing a second
 * card. What survives normalization is exactly {@link ARTIFACT_ID_PATTERN},
 * which is a directory name: no separator, no `..`, nothing a filesystem reads
 * as anything but a name.
 *
 * Normalization is STABLE, which is the property revision depends on: the same
 * input always slugs to the same id, so an agent that writes its id the same
 * way twice revises rather than duplicating.
 */
function artifactId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_ARTIFACT_ID_LENGTH)
    // A trailing `-` can reappear after the slice, and it is cheaper to cut it
    // again than to slice on a boundary.
    .replace(/-+$/g, '');
  return ARTIFACT_ID_PATTERN.test(slug) ? slug : null;
}

export type HostArtifactRead =
  { ok: true; artifact: HostArtifact } | { ok: false; reason: string };

const NO_PAGE =
  "no page to show — 'html' must hold the whole document and 'title' must name it, or 'edits' with 'artifact_id' and 'base_version' must change a page you published.";

/**
 * Read a `show_artifact` tool call's arguments into the page the panel will
 * publish — a whole document, or edits to the latest version of one — or the
 * reason the call carries nothing publishable.
 *
 * Defensive rather than schema-validating, on the rule every host tool's reader
 * follows: the caller is a model, so a field can be anything, and the honest
 * answers are "here is what parsed" and "none of it did" — never a throw across
 * the transport.
 *
 * The html is taken WHOLE and is never trimmed to a cap here. That is the one
 * place this reader departs from its siblings, and it is deliberate: the byte
 * ceiling refuses rather than truncates ({@link MAX_ARTIFACT_HTML_BYTES}), so
 * the size decision belongs to the store that measures the encoded bytes, not
 * to a character count taken before encoding. Leading and trailing whitespace
 * still goes — a model routinely wraps a document in a blank line.
 *
 * A whole document needs a title, since a page with no heading has nothing to be
 * listed as in the rail. Edits may leave it out: the page keeps the one it has.
 */
export function readHostArtifact(
  args: Record<string, unknown>,
): HostArtifactRead {
  // `html` is the documented name; `content` is what a model reaches for when
  // it is thinking of the tool as "show this", and accepting it costs one `??`
  // against a whole page dropped over a synonym.
  const raw = args.html ?? args.content;
  const html = typeof raw === 'string' ? raw.trim() : '';
  const hasEdits = args.edits !== undefined && args.edits !== null;
  if (html.length > 0 && hasEdits) {
    return {
      ok: false,
      reason:
        "pass either 'html' (the whole page) or 'edits' (changes to its latest version), not both.",
    };
  }
  const title = text(args.title, MAX_ARTIFACT_TITLE_LENGTH);
  const id = artifactId(args.artifact_id ?? args.id);
  const summary = text(args.summary, MAX_ARTIFACT_SUMMARY_LENGTH);
  const kind = ArtifactKindSchema.safeParse(
    typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : args.kind,
  );
  const fields = {
    ...(id === null ? {} : { id }),
    ...(summary === null ? {} : { summary }),
    ...(kind.success ? { kind: kind.data } : {}),
  };
  if (!hasEdits) {
    return title === null || html.length === 0
      ? { ok: false, reason: NO_PAGE }
      : { ok: true, artifact: { ...fields, title, html } };
  }
  const patch = readPatch(args, id);
  return typeof patch === 'string'
    ? { ok: false, reason: patch }
    : {
        ok: true,
        artifact: { ...fields, ...(title === null ? {} : { title }), patch },
      };
}

function readPatch(
  args: Record<string, unknown>,
  id: string | null,
): ArtifactPatch | string {
  if (id === null) {
    return "'edits' change a page you already published — name it with its artifact_id.";
  }
  const baseVersion = positiveCount(args.base_version);
  if (baseVersion === null) {
    return "'edits' need 'base_version': the version the last receipt for this page named.";
  }
  if (!Array.isArray(args.edits) || args.edits.length === 0) {
    return "'edits' must be a list of {old_string, new_string} changes.";
  }
  const edits: ArtifactEdit[] = [];
  for (const [index, entry] of args.edits.entries()) {
    const edit = readEdit(entry);
    if (typeof edit === 'string') {
      return `edit ${index + 1}: ${edit}`;
    }
    edits.push(edit);
  }
  return { baseVersion, edits };
}

function readEdit(entry: unknown): ArtifactEdit | string {
  if (typeof entry !== 'object' || entry === null) {
    return 'each edit must be an object with old_string and new_string.';
  }
  const fields = entry as Record<string, unknown>;
  const oldString = fields.old_string ?? fields.oldString;
  const newString = fields.new_string ?? fields.newString;
  if (typeof oldString !== 'string' || typeof newString !== 'string') {
    return 'old_string and new_string must both be text.';
  }
  if (oldString.length === 0) {
    return 'old_string is empty — copy the exact text to replace from the page.';
  }
  if (oldString === newString) {
    return 'old_string and new_string are the same, so it changes nothing.';
  }
  const replaceAll = fields.replace_all ?? fields.replaceAll;
  return {
    oldString,
    newString,
    replaceAll: replaceAll === true || replaceAll === 'true',
  };
}

/**
 * Whether the call asked for the page to be shared. Only a literal true (or
 * the string a model sometimes sends for it) counts — anything else is no.
 */
export function readShareRequested(args: Record<string, unknown>): boolean {
  return args.share === true || args.share === 'true';
}

/** Whether the call asked for a preview rather than a publish: a literal true, or the string a model sends for it. */
export function readPreviewRequested(args: Record<string, unknown>): boolean {
  return args.preview === true || args.preview === 'true';
}

/** The most unreadable texts a receipt lists per theme; the rest are counted. */
export const MAX_PREVIEW_FINDINGS = 12;

/**
 * The receipt of a preview: that nothing was published, where each theme's
 * picture was saved, each text that reads below {@link UNREADABLE_CONTRAST}
 * against the ground behind it, and the markup warnings a publish would list.
 */
export function artifactPreviewResultText(
  outcome: ArtifactPreviewOutcome,
  saved: string[],
): string {
  if (outcome.status === 'unavailable') {
    return `The page could not be previewed (${outcome.reason}). Nothing was published.`;
  }
  if (outcome.status === 'rejected') {
    return `The page could not be previewed, and would not publish either (${outcome.reason}).`;
  }
  const { page, shots } = outcome;
  const partial = shots.some((shot) => shot.unsettled !== undefined);
  const lines = [
    `Preview of "${page.title}" — NOT published: the user sees nothing and no version was written. ${
      partial
        ? "It was opened in the frame the user's chat shows a page in; one picture of each theme is attached. The preview did not finish at least one of them in time, so that picture is not a checked result."
        : "It was drawn in the frame the user's chat shows a page in, with the house style and theme colours applied; one picture of each theme is attached."
    }`,
  ];
  shots.forEach((shot, index) => {
    lines.push(...shotLines(shot, saved[index] ?? null));
  });
  if (page.markup !== null) {
    lines.push(...previewMarkupLines(page.markup));
  }
  const unreadable = shots.some((shot) => shot.findings.length > 0);
  lines.push(
    unreadable
      ? 'Fix every unreadable text before you publish: colour text inside <g-custom> from the theme tokens (var(--geniro-fg), var(--geniro-bg), var(--geniro-surface)), never a fixed light or dark colour, and preview again.'
      : partial
        ? "A picture taken before the preview finished may be missing parts: check it. If what is missing is the page's doing, fix it and preview again; otherwise publish it by calling show_artifact again without preview."
        : 'To publish it, call show_artifact again with the same page and without preview.',
  );
  return lines.join('\n');
}

function shotLines(shot: PreviewShot, path: string | null): string[] {
  const where = path === null ? '' : ` — ${path}`;
  const cut = shot.clipped
    ? ` The picture shows the first ${shot.height}px of a taller page. A block sized by 100vh or height:100% grows with the preview, so if one takes up the picture, give it a height of its own.`
    : '';
  const head = `${capitalized(shot.theme)} theme${where}.${cut}`;
  const { unsettled } = shot;
  const waited =
    unsettled === undefined
      ? []
      : [
          'This picture was taken before the preview finished with the page, so parts of it or its theme colours may be missing. What the preview observed:',
          ...unsettled.waitedFor.map((line) => `  - ${line}`),
        ];
  if (unsettled !== undefined && !unsettled.scanned) {
    return [head, ...waited, 'Its text contrast was not checked.'];
  }
  const total = shot.findings.length + shot.more;
  const unscored = unscoredLines(shot.unscored);
  if (total === 0) {
    const scope = unsettled === undefined ? '' : ' in what was drawn';
    return [
      `${head} No text${unscored.length === 0 ? '' : ' it scored'}${scope} reads below ${UNREADABLE_CONTRAST}:1 against the ground behind it.`,
      ...unscored,
      ...waited,
    ];
  }
  const lines = [
    `${head} Unreadable: ${count(total, 'text')} below ${UNREADABLE_CONTRAST}:1 against the ground behind ${total === 1 ? 'it' : 'them'}:`,
    ...shot.findings
      .slice(0, MAX_PREVIEW_FINDINGS)
      .map((finding, index) => `  ${index + 1}. ${findingLine(finding)}`),
  ];
  const unlisted = total - Math.min(shot.findings.length, MAX_PREVIEW_FINDINGS);
  if (unlisted > 0) {
    lines.push(`  …and ${unlisted} more.`);
  }
  return [...lines, ...unscored, ...waited];
}

/** The texts the scan could not score, named so the agent checks them on the picture instead of reading the scan as clean. */
function unscoredLines({ count: unscored, examples }: UnscoredTexts): string[] {
  if (unscored === 0) {
    return [];
  }
  const reasons = examples.map((example) => example.why).join('; ');
  const quoted = examples
    .filter((example) => example.text !== '')
    .map((example) => `"${example.text}"`)
    .join(', ');
  return [
    `${count(unscored, 'text element')} ${unscored === 1 ? 'was' : 'were'} not scored${reasons === '' ? '' : ` (${reasons})`}; check ${unscored === 1 ? 'it' : 'them'} on the pictures${quoted === '' ? '' : ` — for example ${quoted}`}.`,
  ];
}

function findingLine(finding: ContrastFinding): string {
  const where = finding.where === null ? '' : `, in ${finding.where}`;
  return `"${finding.text}" — ${finding.color} on ${finding.ground} (${finding.ratio.toFixed(1)}:1${where})`;
}

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * The tool result text for one outcome.
 *
 * A RECEIPT, never the document — the point of a published artifact is that the
 * page goes to the screen instead of back through the model's window, and
 * echoing it here would put the whole of it in the conversation twice.
 *
 * The id and version are said because they are what the agent needs to REVISE:
 * an agent that let the store mint an id has no other way to learn it, and
 * would otherwise publish a second page every time it updated its plan.
 *
 * A version of the component format with markup outside the set opens with its
 * warnings, BEFORE the publish line (user decision: publish and warn, as
 * effectively as possible): each with its line, the tag as written and the
 * component to write instead, at most {@link MAX_RECEIPT_WARNINGS}, then the
 * ones the version before had too.
 */
export function hostArtifactResultText(
  outcome: HostArtifactOutcome,
  share: AgentShareOutcome | null = null,
): string {
  if (outcome.status === 'unavailable') {
    return `The artifact could not be shown (${outcome.reason}). Describe it in your reply instead.`;
  }
  if (outcome.status === 'rejected') {
    return `The artifact was not published (${outcome.reason}).`;
  }
  const { artifactId: id, version } = outcome;
  const published =
    version === 1
      ? `Artifact published and shown to the user (artifact_id: ${id}, version 1). Pass that same artifact_id to show_artifact again to revise this page in place — as edits with base_version 1 for a small change.`
      : `Artifact ${id} updated to version ${version} and shown to the user. Edits to it next take base_version ${version}.`;
  const receipt =
    outcome.markup === undefined
      ? published
      : [...markupLines(outcome.markup, id, version), published].join('\n');
  if (share === null) {
    return receipt;
  }
  switch (share.kind) {
    case 'shared':
      return `${receipt}\nShared link: ${share.url}`;
    case 'awaiting-sign-in':
      return `${receipt}\nNot shared yet — the user has been asked to sign in to ${share.label}. You will get a message with the link once they do; do not call show_artifact again to retry.`;
    case 'not-shared':
      return `${receipt}\nNot shared: ${share.reason}.`;
  }
}

/** The most warnings a receipt lists; the rest are counted. */
export const MAX_RECEIPT_WARNINGS = 20;

/** The markup check's lines of a receipt: the warnings, what is still open, and the g-custom share. */
function markupLines(
  markup: PublishedArtifactMarkup,
  id: string,
  version: number,
): string[] {
  const lines: string[] = [];
  const { warnings } = markup;
  if (warnings.length > 0) {
    lines.push(
      `Published with ${count(warnings.length, 'warning')} — this page is not finished until they are fixed (artifact_id: ${id}, version ${version}).`,
      ...warningLines(markup),
    );
    const listed = markup.carried.filter((at) => at <= MAX_RECEIPT_WARNINGS);
    const unlisted = markup.carried.length - listed.length;
    const fix = `Fix them with edits (base_version ${version}).`;
    lines.push(
      markup.previousVersion !== null && markup.carried.length > 0
        ? `Still open from version ${markup.previousVersion}: ${[...listed, ...(unlisted > 0 ? [`${unlisted} more`] : [])].join(', ')}. ${fix}`
        : fix,
    );
  }
  lines.push(...customShareLines(markup));
  return lines;
}

/** A preview's markup lines: the warnings a publish would open with. */
function previewMarkupLines(markup: PublishedArtifactMarkup): string[] {
  const { warnings } = markup;
  return [
    ...(warnings.length === 0
      ? []
      : [
          `Publishing it would warn ${count(warnings.length, 'time')} about markup outside the component set — fix them first:`,
          ...warningLines(markup),
        ]),
    ...customShareLines(markup),
  ];
}

function warningLines({ warnings }: PublishedArtifactMarkup): string[] {
  const lines = warnings
    .slice(0, MAX_RECEIPT_WARNINGS)
    .map(
      (warning, index) =>
        `${index + 1}. line ${warning.line}  ${warning.snippet}  → ${warning.replacement}`,
    );
  if (warnings.length > MAX_RECEIPT_WARNINGS) {
    lines.push(
      `…and ${warnings.length - MAX_RECEIPT_WARNINGS} more, the same kinds of markup further down the page.`,
    );
  }
  return lines;
}

function customShareLines(markup: PublishedArtifactMarkup): string[] {
  return markup.customBlocks > 0
    ? [
        `${count(markup.customBlocks, '<g-custom> block')} ${markup.customBlocks === 1 ? 'holds' : 'hold'} ${Math.round(markup.customShare * 100)}% of the page — keep <g-custom> for what no component expresses.`,
      ]
    : [];
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}
