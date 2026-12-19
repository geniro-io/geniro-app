import { HOST_ANALYZED_THREAD_TOOL } from '../../agents/chat.types';

/** The script function that reads one whole `read_analyzed_thread` answer. */
export const READ_ANALYZED_VALUE = 'readAnalyzedValue';

export const READ_ANALYZED_VALUE_DESCRIBE = `geniro.${READ_ANALYZED_VALUE}(input): Promise<unknown>
Calls geniro.${HOST_ANALYZED_THREAD_TOOL}(input) and, when the page is one part of a document (pageKind "jsonChunk" or "textChunk"), reads the rest of that document's parts by each page's \`next\` until \`lastPart\`, joins their \`text\` and answers the parsed JSON (jsonChunk) or the joined text (textChunk). A "value" or "records" page is answered as it came: a records page's \`next\` reads the following records, which you ask for yourself. A refusal on the way, a part of another kind, or joined text that is not JSON answers {error, message, section, cursor}: \`cursor\` is the input that reads the document's first part again.`;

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
  ns[${JSON.stringify(READ_ANALYZED_VALUE)}] = async (input) => {
    const first = Object.assign({}, input);
    let page = await read(first);
    const kind = page !== null && typeof page === 'object' ? page.pageKind : undefined;
    if (kind !== 'jsonChunk' && kind !== 'textChunk') {
      return page;
    }
    const parts = [];
    for (;;) {
      if (page === null || typeof page !== 'object' || page.pageKind !== kind) {
        const said = page !== null && typeof page === 'object' && typeof page.message === 'string' ? page.message : 'a part of another kind came back';
        return failed(page !== null && typeof page === 'object' && typeof page.error === 'string' ? page.error : 'MIXED_PAGES', said, first);
      }
      parts.push(String(page.text));
      if (page.lastPart === true || page.next === null || typeof page.next !== 'object') {
        break;
      }
      page = await read(Object.assign({}, first, page.next));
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
