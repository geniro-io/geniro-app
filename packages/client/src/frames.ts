import type { ChatEventBody, ChatFrame, ChatState } from './types.js';

/** The frames of one connection's `text/event-stream`; a sign of life is null. */
export async function* framesOf(
  body: AsyncIterable<Uint8Array>,
): AsyncGenerator<ChatFrame | null> {
  const decoder = new TextDecoder();
  let rest = '';
  let states = 0;
  for await (const chunk of body) {
    rest += decoder.decode(chunk, { stream: true });
    const blocks = rest.split('\n\n');
    rest = blocks.pop() ?? '';
    for (const block of blocks) {
      const { id, event, data } = fieldsOf(block);
      if (event === undefined || data === undefined) {
        yield null;
      } else if (event === 'state') {
        states += 1;
        yield {
          event,
          data: JSON.parse(data) as ChatState,
          caughtUp: states > 1,
        };
      } else {
        yield {
          seq: Number(id),
          event,
          data: JSON.parse(data) as unknown,
        } as { seq: number } & ChatEventBody;
      }
    }
  }
}

function fieldsOf(block: string): Partial<Record<string, string>> {
  return Object.fromEntries(
    block.split('\n').flatMap((line) => {
      const colon = line.indexOf(': ');
      return colon < 1 ? [] : [[line.slice(0, colon), line.slice(colon + 2)]];
    }),
  );
}
