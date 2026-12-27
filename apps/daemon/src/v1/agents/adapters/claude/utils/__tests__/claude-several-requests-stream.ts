/**
 * Lines of one `claude -p --output-format stream-json --verbose` turn on claude
 * 2.1.354 (haiku) that read three files one at a time, sanitized: the usage is
 * the probe's, the ids, paths and unread fields are shortened or dropped. Four
 * requests, and `result.usage.iterations` holds the last one alone.
 */
export const SEVERAL_REQUESTS_SESSION = '6fdebbd3-71e0-4898-93f0-fb2aeb03c825';

export const FIRST_REQUEST_CONTEXT = 16_420;
export const LAST_REQUEST_CONTEXT = 16_943;

const request = (
  id: string,
  input: number,
  cacheWrite: number,
  cacheRead: number,
  content: Record<string, unknown>,
): Record<string, unknown> => ({
  type: 'assistant',
  session_id: SEVERAL_REQUESTS_SESSION,
  parent_tool_use_id: null,
  message: {
    model: 'claude-haiku-5-5',
    id,
    type: 'message',
    role: 'assistant',
    content: [content],
    usage: {
      input_tokens: input,
      cache_creation_input_tokens: cacheWrite,
      cache_read_input_tokens: cacheRead,
      output_tokens: 16,
    },
  },
});

const read = (id: string, path: string): Record<string, unknown> => ({
  type: 'tool_use',
  id,
  name: 'Read',
  input: { file_path: path },
});

export const severalRequestsLines: Record<string, unknown>[] = [
  request('msg_01', 2, 2_854, 13_564, read('toolu_a', '/tmp/rec/a.txt')),
  request('msg_02', 2, 176, 16_418, read('toolu_b', '/tmp/rec/b.txt')),
  request('msg_03', 2, 176, 16_594, read('toolu_c', '/tmp/rec/c.txt')),
  request('msg_04', 2, 171, 16_770, { type: 'text', text: 'done' }),
];

export const severalRequestsResult: Record<string, unknown> = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  session_id: SEVERAL_REQUESTS_SESSION,
  stop_reason: 'end_turn',
  result: 'done',
  num_turns: 4,
  total_cost_usd: 0.00150916,
  usage: {
    input_tokens: 8,
    cache_creation_input_tokens: 3_377,
    cache_read_input_tokens: 63_346,
    output_tokens: 399,
    iterations: [
      {
        input_tokens: 2,
        output_tokens: 3,
        cache_read_input_tokens: 16_770,
        cache_creation_input_tokens: 171,
        type: 'message',
      },
    ],
  },
};
