import { HOST_ANALYZED_THREAD_TOOL } from '../../agents/chat.types';

/** The script function that reads one whole `read_analyzed_thread` answer. */
export const READ_ANALYZED_VALUE = 'readAnalyzedValue';

export const READ_ANALYZED_VALUE_DESCRIBE = `geniro.${READ_ANALYZED_VALUE}(input): Promise<unknown>
Calls geniro.${HOST_ANALYZED_THREAD_TOOL}(input) and, when the page is one part of a document (pageKind "jsonChunk" or "textChunk"), reads the rest of that document's parts by each page's \`next\` until \`lastPart\`, joins their \`text\` and answers the parsed JSON (jsonChunk) or the joined text (textChunk). A "value" or "records" page is answered as it came: a records page's \`next\` reads the following records, which you ask for yourself. A refusal on any page, the first included, a read that failed, a part of another kind, or joined text that is not JSON answers {error, message, section, cursor}: \`cursor\` is the input that reads the document's first part again.`;

/**
 * Run in the script's realm before the script, only where the agent may call
 * `read_analyzed_thread`: joins the parts of one document and nothing else.
 */
export function readAnalyzedValueSetup(
  functions: readonly string[],
): string | undefined {
  if (!functions.includes(HOST_ANALYZED_THREAD_TOOL)) {
    return undefined;
  }
  return `(() => {
  const ns = globalThis.geniro;
  const read = ns[${JSON.stringify(HOST_ANALYZED_THREAD_TOOL)}];
  const failed = (error, message, first) => ({
    error,
    message,
    section: first.section === undefined ? null : first.section,
    cursor: first,
  });
  const isRefusal = (page) =>
    page !== null && typeof page === 'object' && typeof page.error === 'string';
  const attempt = async (query, first) => {
    try {
      return { page: await read(query) };
    } catch (error) {
      if (error && error.kind === 'calls') {
        throw error;
      }
      return {
        failure: failed(
          'READ_FAILED',
          String((error && error.message) || error),
          first,
        ),
      };
    }
  };
  ns[${JSON.stringify(READ_ANALYZED_VALUE)}] = async (input) => {
    const first = Object.assign({}, input);
    const opened = await attempt(first, first);
    if (opened.failure) {
      return opened.failure;
    }
    let page = opened.page;
    if (isRefusal(page)) {
      return failed(page.error, typeof page.message === 'string' ? page.message : '', first);
    }
    const kind = page !== null && typeof page === 'object' ? page.pageKind : undefined;
    if (kind !== 'jsonChunk' && kind !== 'textChunk') {
      return page;
    }
    const parts = [];
    for (;;) {
      if (isRefusal(page)) {
        return failed(page.error, typeof page.message === 'string' ? page.message : '', first);
      }
      if (page === null || typeof page !== 'object' || page.pageKind !== kind) {
        return failed('MIXED_PAGES', 'a part of another kind came back', first);
      }
      parts.push(String(page.text));
      if (page.lastPart === true || page.next === null || typeof page.next !== 'object') {
        break;
      }
      const next = await attempt(Object.assign({}, first, page.next), first);
      if (next.failure) {
        return next.failure;
      }
      page = next.page;
    }
    const text = parts.join('');
    if (kind === 'textChunk') {
      return text;
    }
    try {
      return JSON.parse(text);
    } catch (error) {
      return failed('NOT_JSON', 'the joined parts are not JSON: ' + String(error && error.message), first);
    }
  };
})();`;
}
