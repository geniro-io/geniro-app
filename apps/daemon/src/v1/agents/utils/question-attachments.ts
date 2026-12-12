/**
 * The pages a question card is about, resolved once when its
 * `approval_request` row is written and kept on that row.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/question-attachments-payload.ts`
 * reads `attachments` back off the row and off the
 * relayed card (`ThreadQuestionCardInput`). A key renamed here is renamed
 * there. A page's serving key is never stored: the renderer reads it from the
 * thread's own artifact listing when it draws the card.
 */

export const MAX_QUESTION_ATTACHMENTS = 3;

export interface QuestionAttachment {
  kind: 'artifact';
  artifactId: string;
  title: string;
  version: number;
}

export interface QuestionAttachmentFields {
  attachments: QuestionAttachment[];
}

/** One page of the run at its newest version, as its artifact listing names it. */
export interface QuestionPage {
  artifactId: string;
  title: string;
  version: number;
}

/** The words of a question card: everything the user reads on it. */
export interface QuestionWords {
  title?: string | null;
  questions: readonly {
    question: string;
    header?: string | null;
    options: readonly { label: string; description?: string | null }[];
  }[];
}

/** A shorter title or id is too likely to occur in ordinary words, so it never counts as naming its page. */
export const MIN_PAGE_NAME_LENGTH = 8;

const QUOTE_MARKS = /["'`«»“”„‟‘’‚‛‹›]/g;
const DASHES = /[\u2010-\u2015\u2212]/g;

function normalizedWords(text: string): string {
  return text
    .toLowerCase()
    .replace(QUOTE_MARKS, ' ')
    .replace(DASHES, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function textOf(words: QuestionWords): string {
  return [
    words.title ?? '',
    ...words.questions.flatMap((question) => [
      question.question,
      question.header ?? '',
      ...question.options.flatMap((option) => [
        option.label,
        option.description ?? '',
      ]),
    ]),
  ].join('\n');
}

function namesId(text: string, artifactId: string): boolean {
  const escaped = artifactId
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9_-])${escaped}($|[^a-z0-9_-])`).test(text);
}

/**
 * The run's pages a question's words name — by full title, matched without
 * case, quote marks or runs of spaces, or by id as a whole token, either at
 * least {@link MIN_PAGE_NAME_LENGTH} long — in the listing's order.
 */
export function pagesNamedIn(
  words: QuestionWords,
  pages: readonly QuestionPage[],
): QuestionPage[] {
  const raw = textOf(words);
  const text = normalizedWords(raw);
  const lowered = raw.toLowerCase();
  return pages.filter((page) => {
    const title = normalizedWords(page.title);
    return (
      (title.length >= MIN_PAGE_NAME_LENGTH && text.includes(title)) ||
      (page.artifactId.length >= MIN_PAGE_NAME_LENGTH &&
        namesId(lowered, page.artifactId))
    );
  });
}

/** What is told of a question that needs more pages than a card shows: every one of them, so none is dropped unseen. */
export function tooManyQuestionPagesText(ids: readonly string[]): string {
  const quoted = ids.map((id) => `'${id}'`).join(', ');
  return `A card shows at most ${MAX_QUESTION_ATTACHMENTS} pages, and this question needs ${ids.length}: ${quoted}. Put what the user must judge on one summary page, pass that page in 'artifacts' and name no other page in the question.`;
}

/** What a CLI's own question tool is told when its words name pages it cannot carry. */
export function cliQuestionNamesPagesText(
  pages: readonly QuestionPage[],
): string {
  const named = pages
    .map((page) => `«${page.title}» ('${page.artifactId}')`)
    .join(', ');
  const ids = pages.map((page) => page.artifactId);
  const lead = `Not asked: this question names ${named}, a page this thread published, and a question tool of your CLI's own carries no page, so the user would get the card without it.`;
  return ids.length > MAX_QUESTION_ATTACHMENTS
    ? `${lead} Ask it again with geniro's ask_user_question. ${tooManyQuestionPagesText(ids)}`
    : `${lead} Ask it again with geniro's ask_user_question and artifacts: [${ids.map((id) => `'${id}'`).join(', ')}].`;
}

/**
 * The card's attachments: exactly the pages the asking agent passed, each once
 * at its newest version, in its order. Nothing is ever attached for it — a
 * question that passed none attaches none.
 */
export function questionAttachmentsOf(
  explicit: readonly string[],
  pages: readonly QuestionPage[],
): QuestionAttachmentFields {
  const byId = new Map(pages.map((page) => [page.artifactId, page]));
  const attachments = [...new Set(explicit)].flatMap(
    (artifactId): QuestionAttachment[] => {
      const page = byId.get(artifactId);
      return page === undefined
        ? []
        : [
            {
              kind: 'artifact',
              artifactId,
              title: page.title,
              version: page.version,
            },
          ];
    },
  );
  return {
    attachments: attachments.slice(0, MAX_QUESTION_ATTACHMENTS),
  };
}
