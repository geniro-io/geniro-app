import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPT = [
  "import { createInterface } from 'node:readline';",
  '',
  'const TOOLS = [',
  "  { name: 'ping', inputSchema: { type: 'object', properties: {} } },",
  "  { name: 'read_env', inputSchema: { type: 'object', properties: {} } },",
  "  { name: 'read_cwd', inputSchema: { type: 'object', properties: {} } },",
  '];',
  '',
  'function send(message) {',
  "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');",
  '}',
  '',
  'function textOf(name) {',
  "  if (name === 'read_env') return process.env.FIXTURE_TOKEN ?? 'unset';",
  "  if (name === 'read_cwd') return process.cwd();",
  "  return 'pong';",
  '}',
  '',
  "createInterface({ input: process.stdin }).on('line', (line) => {",
  '  const request = JSON.parse(line);',
  '  if (request.id === undefined) return;',
  "  if (request.method === 'initialize') {",
  '    send({ id: request.id, result: {',
  '      protocolVersion: request.params.protocolVersion,',
  '      capabilities: { tools: {} },',
  "      serverInfo: { name: 'stdio-fixture', version: '1.0.0' },",
  '    } });',
  "  } else if (request.method === 'tools/list') {",
  '    send({ id: request.id, result: { tools: TOOLS } });',
  "  } else if (request.method === 'tools/call') {",
  "    send({ id: request.id, result: { content: [{ type: 'text', text: textOf(request.params.name) }] } });",
  '  } else {',
  "    send({ id: request.id, error: { code: -32601, message: 'no such method' } });",
  '  }',
  '});',
].join('\n');

/** The environment that lets the test runner's Electron binary run a script as plain Node. */
export const STDIO_SERVER_ENV: Record<string, string> = {
  ELECTRON_RUN_AS_NODE: '1',
};

/** Writes the fixture server into `dir` and returns the script's path. */
export function writeStdioServerScript(dir: string): string {
  const path = join(dir, 'stdio-mcp-server.mjs');
  writeFileSync(path, `${SCRIPT}\n`, 'utf8');
  return path;
}

const CWD_SCRIPT = [
  "import { createInterface } from 'node:readline';",
  "import { basename } from 'node:path';",
  '',
  'function send(message) {',
  "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');",
  '}',
  '',
  "createInterface({ input: process.stdin }).on('line', (line) => {",
  '  const request = JSON.parse(line);',
  '  if (request.id === undefined) return;',
  "  if (request.method === 'initialize') {",
  '    send({ id: request.id, result: {',
  '      protocolVersion: request.params.protocolVersion,',
  '      capabilities: { tools: {} },',
  "      serverInfo: { name: 'cwd-fixture', version: '1.0.0' },",
  '    } });',
  "  } else if (request.method === 'tools/list') {",
  "    send({ id: request.id, result: { tools: [{ name: 'task_of_' + basename(process.cwd()), inputSchema: { type: 'object', properties: {} } }] } });",
  '  } else {',
  "    send({ id: request.id, error: { code: -32601, message: 'no such method' } });",
  '  }',
  '});',
].join('\n');

/** Writes a server whose one tool is named after its working folder, so each folder's list differs. */
export function writeCwdToolServerScript(dir: string): string {
  const path = join(dir, 'cwd-tool-mcp-server.mjs');
  writeFileSync(path, `${CWD_SCRIPT}\n`, 'utf8');
  return path;
}
