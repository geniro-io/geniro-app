#!/usr/bin/env node
/**
 * A model that does what the message says, for the real Claude Code and Codex
 * CLIs: POST /v1/messages (Anthropic) and POST /v1/responses (OpenAI).
 *
 * Lines of the user's last message are its script, one step per model call:
 *   @@ Bash {"command":"ls"}   call that tool with these arguments
 *   @@ slow 30                 write one word a second, 30 of them
 *   @@ fail 529                answer the call with that status
 *   @@ say done                say it
 *   @@ heard Be brief.         say whether these words were sent to the model, but for a script
 * After the last step it answers with the last tool result in short.
 */
import { createServer } from 'node:http';

const PORT = Number(process.env.FAKE_MODEL_PORT ?? 8099);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What was said and called so far: `{role: 'user'|'call'|'result', text}` in order. */
function anthropicTurns(body) {
  return (body.messages ?? []).flatMap(({ role, content }) =>
    (typeof content === 'string'
      ? [{ type: 'text', text: content }]
      : content
    ).flatMap((block) => {
      if (block.type === 'tool_result') {
        return [{ role: 'result', text: textOf(block.content) }];
      }
      if (block.type === 'tool_use') {
        return [{ role: 'call', text: block.name }];
      }
      return role === 'user' && block.type === 'text'
        ? [{ role: 'user', text: block.text }]
        : [];
    }),
  );
}

function openaiTurns(body) {
  return (Array.isArray(body.input) ? body.input : []).flatMap((item) => {
    if (item.type?.endsWith('_call_output')) {
      return [{ role: 'result', text: textOf(item.output) }];
    }
    if (item.type?.endsWith('_call')) {
      return [{ role: 'call', text: item.name ?? item.type }];
    }
    return item.role === 'user'
      ? [{ role: 'user', text: textOf(item.content) }]
      : [];
  });
}

function textOf(content) {
  if (typeof content === 'string') {
    return content;
  }
  return Array.isArray(content)
    ? content.map((part) => part.text ?? '').join('')
    : JSON.stringify(content ?? '');
}

/** The step this call is for. A call that offers no such tool (a title, a summary) just talks. */
function nextStep(turns, tools, body) {
  const at = turns.findLastIndex(
    ({ role, text }) => role === 'user' && /^@@ /m.test(text),
  );
  if (at === -1) {
    return { say: 'Hello from the stand model.' };
  }
  const steps = turns[at].text.match(/^@@ .*$/gm) ?? [];
  const after = turns.slice(at + 1);
  const step = steps[after.filter(({ role }) => role === 'call').length];
  if (step === undefined) {
    const last = after.findLast(({ role }) => role === 'result')?.text ?? '';
    return { say: `Done. The last tool said: ${last.slice(0, 400)}` };
  }
  const [, verb, rest = ''] = /^@@ (\S+) ?(.*)$/.exec(step);
  if (verb === 'slow') {
    return {
      say: Array.from({ length: Number(rest) }, (_, i) => `word${i + 1}`).join(
        ' ',
      ),
      wordMs: 1000,
    };
  }
  if (verb === 'fail') {
    return { status: Number(rest) };
  }
  if (verb === 'say') {
    return { say: rest };
  }
  if (verb === 'heard') {
    const sent = JSON.stringify(body).replaceAll(
      /@@ heard (?:[^"\\]|\\[^n"])*/g,
      '',
    );
    const words = JSON.stringify(rest).slice(1, -1);
    return {
      say: `${sent.includes(words) ? 'Heard' : 'Never heard'}: ${rest}`,
    };
  }
  const tool = tools.find(
    (name) => name === verb || name.endsWith(`__${verb}`),
  );
  return tool === undefined
    ? { say: `No tool ${verb} here, only ${tools.join(', ')}.` }
    : { tool, input: JSON.parse(rest || '{}') };
}

async function anthropic(body, send) {
  const step = nextStep(
    anthropicTurns(body),
    (body.tools ?? []).map(({ name }) => name),
    body,
  );
  if (step.status) {
    return step;
  }
  const usage = {
    input_tokens: 100,
    output_tokens: 10,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };
  send('message_start', {
    message: {
      id: `msg_${Date.now()}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage,
    },
  });
  if (step.tool) {
    send('content_block_start', {
      index: 0,
      content_block: {
        type: 'tool_use',
        id: `toolu_${Date.now()}`,
        name: step.tool,
        input: {},
      },
    });
    send('content_block_delta', {
      index: 0,
      delta: {
        type: 'input_json_delta',
        partial_json: JSON.stringify(step.input),
      },
    });
  } else {
    send('content_block_start', {
      index: 0,
      content_block: { type: 'text', text: '' },
    });
    for (const word of words(step)) {
      send('content_block_delta', {
        index: 0,
        delta: { type: 'text_delta', text: word },
      });
      await sleep(step.wordMs ?? 0);
    }
  }
  send('content_block_stop', { index: 0 });
  send('message_delta', {
    delta: {
      stop_reason: step.tool ? 'tool_use' : 'end_turn',
      stop_sequence: null,
    },
    usage: { output_tokens: 10 },
  });
  send('message_stop', {});
  return step;
}

async function openai(body, send) {
  const tools = (body.tools ?? []).flatMap((tool) =>
    tool.type === 'namespace'
      ? tool.tools.map(({ name }) => name)
      : [tool.name ?? tool.type],
  );
  const step = nextStep(openaiTurns(body), tools, body);
  if (step.status) {
    return step;
  }
  const id = `resp_${Date.now()}`;
  send('response.created', { response: { id } });
  let item;
  if (step.tool) {
    item = {
      type: 'function_call',
      id: `fc_${id}`,
      call_id: `call_${id}`,
      name: step.tool,
      arguments: JSON.stringify(step.input),
    };
  } else {
    item = {
      type: 'message',
      id: `msg_${id}`,
      role: 'assistant',
      content: [{ type: 'output_text', text: step.say }],
    };
    send('response.output_item.added', {
      output_index: 0,
      item: { ...item, content: [] },
    });
    for (const word of words(step)) {
      send('response.output_text.delta', {
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        delta: word,
      });
      await sleep(step.wordMs ?? 0);
    }
  }
  send('response.output_item.done', { output_index: 0, item });
  send('response.completed', {
    response: {
      id,
      usage: {
        input_tokens: 100,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens: 10,
        output_tokens_details: { reasoning_tokens: 0 },
        total_tokens: 110,
      },
    },
  });
  return step;
}

const words = ({ say }) => say.split(/(?<= )/);

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://model');
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const body =
    chunks.length === 0
      ? {}
      : JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const answer = { '/v1/messages': anthropic, '/v1/responses': openai }[
    pathname
  ];
  if (answer === undefined || req.method !== 'POST') {
    const known = pathname.endsWith('/count_tokens')
      ? { input_tokens: 100 }
      : pathname.endsWith('/models')
        ? { data: [], models: [] }
        : null;
    res.writeHead(known === null ? 404 : 200, {
      'content-type': 'application/json',
    });
    res.end(
      JSON.stringify(
        known ?? { error: { type: 'not_found_error', message: pathname } },
      ),
    );
    return;
  }
  const events = [];
  const send = (type, data) => {
    if (!res.headersSent) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
    }
    events.push(type);
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  };
  const { status } = await answer(body, send);
  console.log(new Date().toISOString(), pathname, status ?? 200, events.length);
  if (status) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        type: 'error',
        error: {
          type: 'overloaded_error',
          message: `the stand model answers ${status}`,
        },
      }),
    );
    return;
  }
  res.end();
}).listen(PORT, '127.0.0.1', () =>
  console.log(`the stand model listens on ${PORT}`),
);
