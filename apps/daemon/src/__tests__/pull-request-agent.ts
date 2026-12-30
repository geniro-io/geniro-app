import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A claude that opens the pull requests its prompt names (`OPEN <url>`) the way
 * the real one reports them, works until a file exists for `WORK <file>`, and
 * answers anything else at once. Every prompt it was handed is logged whole.
 */
const PULL_REQUEST_CLAUDE = `#!/usr/bin/env node
'use strict';
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const LOG = __LOG__;
const argv = process.argv.slice(2);
const flag = (name) => { const at = argv.indexOf(name); return at === -1 ? null : argv[at + 1] || null; };
const SESSION = flag('--resume') || flag('--session-id') || randomUUID();
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const assistant = (content, stop) => send({ type: 'assistant', session_id: SESSION, parent_tool_use_id: null, message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', model: 'stub', content, stop_reason: stop, stop_sequence: null, usage } });
let work = null;
const ended = (subtype) => send({ type: 'result', subtype, is_error: subtype !== 'success', session_id: SESSION, result: 'Done.', num_turns: 1, duration_ms: 0, total_cost_usd: 0, usage, permission_denials: [] });
const done = () => {
  assistant([{ type: 'text', text: 'Done.' }], 'end_turn');
  ended('success');
};
const textOf = ({ message }) => typeof message.content === 'string' ? message.content : message.content.map((block) => block.text || '').join('');
if (argv.includes('--version')) {
  process.stdout.write('2.1.325 (Claude Code)\\n');
} else if (argv[0] === 'auth') {
  send({ loggedIn: true, authMethod: 'stub' });
} else if (!argv.includes('--input-format')) {
  send({ type: 'result', subtype: 'success', is_error: false, result: '', session_id: SESSION });
} else {
  createInterface({ input: process.stdin }).on('line', (line) => {
    const said = JSON.parse(line);
    if (said.type === 'control_request') {
      const kind = said.request && said.request.subtype;
      if (kind === 'interrupt') {
        clearInterval(work);
        ended('error_during_execution');
      }
      send({ type: 'control_response', response: { subtype: 'success', request_id: said.request_id, response: kind === 'mcp_status' ? { mcpServers: [{ name: 'geniro', status: 'connected' }] } : kind === 'initialize' ? { models: [], commands: [] } : {} } });
      return;
    }
    if (said.type !== 'user') return;
    const text = textOf(said);
    const config = flag('--mcp-config');
    const mcp = config === null ? null : JSON.parse(readFileSync(config, 'utf8')).mcpServers.geniro;
    appendFileSync(LOG, JSON.stringify({ cwd: process.cwd(), text, mcp }) + '\\n');
    send({ type: 'system', subtype: 'init', session_id: SESSION, cwd: process.cwd(), model: 'stub', tools: ['Bash'], mcp_servers: [], permissionMode: 'default', apiKeySource: 'none', claude_code_version: '2.1.325' });
    send({ type: 'user', session_id: SESSION, parent_tool_use_id: null, message: said.message, isReplay: true });
    for (const [, url] of text.matchAll(/OPEN (https:\\S+)/g)) {
      const id = 'toolu_' + randomUUID();
      const command = url.includes('/-/') ? 'glab mr create --fill' : 'gh pr create --fill';
      assistant([{ type: 'tool_use', id, name: 'Bash', input: { command } }], 'tool_use');
      send({ type: 'user', session_id: SESSION, parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: url, is_error: false }] } });
    }
    const [, file] = /WORK (\\S+)/.exec(text) || [];
    if (!file) return done();
    work = setInterval(() => { if (existsSync(file)) { clearInterval(work); done(); } }, 50);
  }).on('close', () => process.exit(0));
}
`;

interface AgentTurn {
  cwd: string;
  text: string;
  mcp: { url: string; headers: { Authorization: string } } | null;
}

export interface PullRequestAgent {
  /** What `GENIRO_CLI_PATHS` takes. */
  cliPaths: string;
  /** Every prompt the agent was handed in `cwd`, oldest first. */
  prompts(cwd: string): string[];
  /** Geniro's own MCP endpoint the last turn in `cwd` was given, with the member's call token. */
  endpoint(cwd: string): { url: string; authorization: string };
}

/** Writes the agent into `dir`; every other CLI is a command that fails. */
export function writePullRequestAgent(dir: string): PullRequestAgent {
  const log = join(dir, 'prompts.log');
  const claude = join(dir, 'claude');
  writeFileSync(
    claude,
    PULL_REQUEST_CLAUDE.replace('__LOG__', JSON.stringify(log)),
  );
  chmodSync(claude, 0o755);
  const turns = (cwd: string): AgentTurn[] =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as AgentTurn)
          .filter((entry) => entry.cwd.endsWith(cwd))
      : [];
  return {
    cliPaths: JSON.stringify({
      claude,
      'cursor-agent': '/usr/bin/false',
      codex: '/usr/bin/false',
      grok: '/usr/bin/false',
    }),
    prompts: (cwd) => turns(cwd).map((entry) => entry.text),
    endpoint: (cwd) => {
      const mcp = turns(cwd).at(-1)?.mcp;
      if (mcp === undefined || mcp === null) {
        throw new Error(`no turn in ${cwd} was given an MCP endpoint`);
      }
      return { url: mcp.url, authorization: mcp.headers.Authorization };
    },
  };
}
