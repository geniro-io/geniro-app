import { chmodSync, writeFileSync } from 'node:fs';

/**
 * A claude that does what its prompt says, one word first: `ASK` puts a
 * question, `RUN <command>` asks to run it, `WORK <file>` works until that file
 * is there, `FAIL` fails, `OPEN <url>` opens a pull request, `TOOL <name>
 * <arguments>` calls a tool of Geniro's and answers what it said, anything else is answered. Each prompt it is handed
 * goes to `log`, one JSON string a line.
 */
export function writeScriptedClaude(path: string, log: string): void {
  writeFileSync(`${path}.cjs`, scriptOf(log));
  // Through a shell: the runtime's own path can hold a space, which `#!` cannot.
  writeFileSync(
    path,
    `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '${process.execPath}' '${path}.cjs' "$@"\n`,
  );
  chmodSync(path, 0o755);
}

const scriptOf = (
  log: string,
): string => `const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const argv = process.argv.slice(2);
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const session_id = flag('--resume') ?? flag('--session-id') ?? randomUUID();
const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const send = (message) => process.stdout.write(JSON.stringify({ session_id, ...message }) + '\\n');
const textOf = ({ content }) => (typeof content === 'string' ? content : content.map(({ text }) => text ?? '').join(''));
const waiting = new Map();
const speak = (content) => send({ type: 'assistant', parent_tool_use_id: null, message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', model: 'stub', content, stop_reason: 'end_turn', stop_sequence: null, usage } });
const end = (text, is_error = false) => {
  if (!is_error) speak([{ type: 'text', text }]);
  send({ type: 'result', subtype: is_error ? 'error_during_execution' : 'success', is_error, result: text, errors: is_error ? [text] : [], num_turns: 1, duration_ms: 0, total_cost_usd: 0, usage, permission_denials: [] });
};
const askFor = (tool_name, input, answered) => {
  const id = 'toolu_' + randomUUID();
  speak([{ type: 'tool_use', id, name: tool_name, input }]);
  const request_id = randomUUID();
  waiting.set(request_id, answered);
  send({ type: 'control_request', request_id, request: { subtype: 'can_use_tool', tool_name, input, tool_use_id: id } });
};
const work = (text) => {
  const [, word, rest] = /^(\\S+)\\s*([^]*)$/.exec(text) ?? [];
  if (word === 'ASK') {
    askFor('AskUserQuestion', { questions: [{ question: 'Keep local time or switch to UTC?', header: 'Time', multiSelect: false, options: [{ label: 'Keep local time', description: 'As now' }, { label: 'Switch to UTC', description: 'For all' }] }] }, (said) => end('Heard: ' + JSON.stringify(said.updatedInput?.answers ?? said.message ?? null)));
  } else if (word === 'RUN') {
    askFor('Bash', { command: rest }, (said) => end(said.behavior === 'allow' ? 'Ran it' : 'Did not run it'));
  } else if (word === 'WORK') {
    const wait = setInterval(() => {
      if (!existsSync(rest)) return;
      clearInterval(wait);
      end('Finished ' + rest);
    }, 20);
  } else if (word === 'TOOL') {
    const [, name, given] = /^(\\S+)\\s*([^\\n]*)/.exec(rest);
    const config = flag('--mcp-config');
    const { mcpServers } = JSON.parse(config.startsWith('{') ? config : readFileSync(config, 'utf8'));
    const { url, headers } = Object.values(mcpServers)[0];
    fetch(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: JSON.parse(given || '{}') } }),
    }).then((answer) => answer.text()).then((said) => end('Tool said: ' + said), (why) => end(String(why), true));
  } else if (word === 'OPEN') {
    const id = 'toolu_' + randomUUID();
    speak([{ type: 'tool_use', id, name: 'Bash', input: { command: 'gh pr create --fill' } }]);
    send({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: rest, is_error: false }] } });
    end('Opened ' + rest);
  } else if (word === 'FAIL') {
    end('It broke', true);
  } else {
    end('You said: ' + text);
  }
};
if (argv.includes('--version')) {
  process.stdout.write('2.1.325 (Claude Code)\\n');
} else if (argv[0] === 'auth') {
  send({ loggedIn: true, authMethod: 'stub' });
} else if (!argv.includes('--input-format')) {
  send({ type: 'result', subtype: 'success', is_error: false, result: '' });
} else {
  createInterface({ input: process.stdin }).on('line', (line) => {
    const said = JSON.parse(line);
    if (said.type === 'control_request') {
      const kind = said.request?.subtype;
      const response = kind === 'mcp_status' ? { mcpServers: [{ name: 'geniro', status: 'connected' }] } : kind === 'initialize' ? { models: [], commands: [] } : {};
      send({ type: 'control_response', response: { subtype: 'success', request_id: said.request_id, response } });
    } else if (said.type === 'control_response') {
      const answered = waiting.get(said.response.request_id);
      waiting.delete(said.response.request_id);
      answered?.(said.response.response ?? {});
    } else if (said.type === 'user') {
      const text = textOf(said.message);
      appendFileSync(${JSON.stringify(log)}, JSON.stringify(text) + '\\n');
      const systemFile = flag('--append-system-prompt-file');
      const system = systemFile ? readFileSync(systemFile, 'utf8') : flag('--append-system-prompt');
      if (system) appendFileSync(${JSON.stringify(log)} + '.system', JSON.stringify([text, system]) + '\\n');
      send({ type: 'system', subtype: 'init', cwd: process.cwd(), model: 'stub', tools: [], mcp_servers: [], permissionMode: 'default', apiKeySource: 'none', claude_code_version: '2.1.325' });
      send({ type: 'user', parent_tool_use_id: null, message: said.message, isReplay: true });
      work(text.trim());
    }
  }).on('close', () => process.exit(0));
}
`;
