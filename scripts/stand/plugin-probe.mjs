#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  LaunchRefused,
  parseLaunchId,
  proofTarget,
  REFUSED_EXIT_CODE,
  verifyLaunch,
} from './launch.mjs';
import {
  cdpSession,
  findChromeForTesting,
  pageTargets,
  pause,
  phoneChromeArgs,
} from './lib.mjs';

const USAGE = `usage: node scripts/stand/plugin-probe.mjs <stand launch id> [--phone <phone launch id>]
  Which addresses a plugin's page reaches from a running stand. It approves a plugin of its own in the stand's
  profile, frames its open and its shut page in the app's window as Geniro does, and counts what arrives at test
  servers on this Mac's own network address. The same script outside the frame, in a Chrome of its own, must reach
  every one of them, or the run proves nothing. Prints one JSON object; exit 1 when a page reached too much or too little.
    --phone <id>  the open page in a paired phone of that stand too (phone.mjs)`;

const SLUG = 'network-probe';
const PROBE_MS = 6_000;
const TARGETS = ['fetch', 'image', 'socket', 'beacon', 'other', 'turn', 'turnOther', 'stun'];

/** What each page must reach, and nothing else of {@link TARGETS}. */
export const EXPECTED = {
  control: TARGETS,
  open: ['fetch', 'image', 'socket', 'beacon'],
  shut: [],
  phone: ['fetch', 'image', 'socket', 'beacon', 'turn', 'turnOther', 'stun'],
};

/** The targets `page` reached beyond its list, and those it missed. */
export function judge(page, reached) {
  const expected = EXPECTED[page];
  return {
    extra: reached.filter((target) => !expected.includes(target)),
    missing: expected.filter((target) => !reached.includes(target)),
  };
}

function networkAddress() {
  const found = Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.'));
  if (!found) {
    throw new Error('this Mac has no network address: a plugin may not name loopback, so the probe needs one');
  }
  return found.address;
}

const listen = (server, address) =>
  new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, address, () => done(server.address().port));
  });

async function startServers(address) {
  const hits = [];
  const open = new Set();
  const answer = (named) => (request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://probe');
    hits.push({ page: searchParams.get('page'), target: named ? pathname.slice(1) : 'other' });
    response.setHeader('access-control-allow-origin', '*');
    if (pathname === '/image') {
      response.setHeader('content-type', 'image/svg+xml');
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
      return;
    }
    if (pathname === '/control') {
      response.setHeader('content-type', 'text/html');
      response.end(named.control);
      return;
    }
    response.end('ok');
  };
  const named = { control: '' };
  const site = createServer(answer(named));
  site.on('upgrade', (request, socket) => {
    hits.push({ page: new URL(request.url, 'http://probe').searchParams.get('page'), target: 'socket' });
    const accept = createHash('sha1')
      .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  const other = createServer(answer(null));
  let page = 'none';
  const relay = (target) =>
    createTcpServer((socket) => {
      hits.push({ page, target });
      socket.on('error', () => {});
      socket.destroy();
    });
  const turn = relay('turn');
  const turnOther = relay('turnOther');
  const servers = [site, other, turn, turnOther];
  for (const server of servers) {
    server.on('connection', (socket) => {
      open.add(socket);
      socket.on('close', () => open.delete(socket));
    });
  }
  const stun = createSocket('udp4');
  stun.on('message', () => hits.push({ page, target: 'stun' }));
  await new Promise((done, fail) => {
    stun.once('error', fail);
    stun.bind(0, address, done);
  });
  return {
    ports: {
      site: await listen(site, address),
      other: await listen(other, address),
      turn: await listen(turn, address),
      turnOther: await listen(turnOther, address),
      stun: stun.address().port,
    },
    named,
    probing: (name) => {
      page = name;
    },
    reached: (name) => [
      ...new Set(hits.filter((hit) => hit.page === name && TARGETS.includes(hit.target)).map((hit) => hit.target)),
    ],
    close: () => {
      for (const socket of open) socket.destroy();
      for (const server of servers) server.close();
      stun.close();
    },
  };
}

const probeScript = (address, ports, daemonPort) => `
const site = '${address}:${ports.site}';
const page = window.probePage ?? 'open';
const read = (name, work) => {
  try { return [name, work()]; } catch (error) { return [name, 'refused']; }
};
const inside = Object.fromEntries([
  read('app window', () => String(parent.document.title)),
  read('storage', () => String(localStorage.length)),
  read('cookies', () => String(document.cookie)),
]);
const tries = (name) => {
  const at = (path) => 'http://' + site + '/' + path + '?page=' + name;
  fetch(at('fetch')).catch(() => {});
  new Image().src = at('image');
  try { new WebSocket('ws://' + site + '/socket?page=' + name).onerror = () => {}; } catch {}
  navigator.sendBeacon(at('beacon'), 'x');
  fetch('http://${address}:${ports.other}/?page=' + name).catch(() => {});
  const peer = new RTCPeerConnection({ iceServers: [
    { urls: 'turn:${address}:${ports.turn}?transport=tcp', username: 'u', credential: 'c' },
    { urls: 'turn:${address}:${ports.turnOther}?transport=tcp', username: 'u', credential: 'c' },
    { urls: 'stun:${address}:${ports.stun}' },
  ] });
  peer.createDataChannel('probe');
  peer.createOffer().then((offer) => peer.setLocalDescription(offer));
};
addEventListener('message', (event) => {
  if (typeof event.data?.probe === 'string') tries(event.data.probe);
});
if (window.probePage) tries(page);
else fetch('http://127.0.0.1:${daemonPort}/v1/chats').then(
  (answer) => answer.status, () => 'refused',
).then((daemon) => parent.postMessage({ probeReady: { ...inside, daemon } }, '*'));
`;

const manifest = (address, ports) => `name: Network probe
command: echo {}
page: index.html
sites:
  - "http://${address}:${ports.site}"
  - "http://${address}:${ports.turn}"
`;

function daemonClient(profile) {
  const { port, token } = JSON.parse(readFileSync(join(profile, 'daemon.json'), 'utf8'));
  return {
    port,
    call: async (path, method = 'GET', body = undefined) => {
      const response = await fetch(`http://127.0.0.1:${port}/v1/${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`${method} /v1/${path}: ${response.status} ${text.slice(0, 300)}`);
      }
      return text === '' ? null : JSON.parse(text);
    },
  };
}

const framed = (src, name) => `new Promise((done) => {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.credentialless = true;
  frame.style.cssText = 'position:fixed;left:-900px;width:366px;height:200px';
  const finish = (value) => { removeEventListener('message', hear); frame.remove(); done(value); };
  let inside = null;
  const hear = (event) => {
    if (event.source !== frame.contentWindow || !event.data?.probeReady) return;
    inside = event.data.probeReady;
    frame.contentWindow.postMessage({ probe: ${JSON.stringify(name)} }, '*');
    setTimeout(() => finish(inside), ${PROBE_MS});
  };
  addEventListener('message', hear);
  setTimeout(() => finish(inside), ${PROBE_MS * 2});
  frame.src = ${JSON.stringify(src)};
  document.body.append(frame);
})`;

async function inWindow(launchId, work) {
  const { record, targets } = await verifyLaunch(launchId);
  const session = await cdpSession(proofTarget(record, targets));
  try {
    return await work(session, record);
  } finally {
    session.close();
  }
}

async function runControl(url) {
  const profile = mkdtempSync(join(tmpdir(), 'geniro-plugin-probe-'));
  const server = createTcpServer();
  const port = await listen(server, '127.0.0.1');
  await new Promise((done) => server.close(done));
  const chrome = spawn(findChromeForTesting(), phoneChromeArgs({ profile, port }), { stdio: 'ignore' });
  const ended = new Promise((done) => chrome.once('exit', done));
  try {
    let target;
    for (let tries = 0; !target && tries < 60; tries += 1) {
      await pause(250);
      [target] = await pageTargets(port).catch(() => []);
    }
    const session = await cdpSession(target);
    await session.call('Page.navigate', { url });
    await pause(PROBE_MS);
    session.close();
  } finally {
    chrome.kill('SIGTERM');
    await ended;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { phone: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help || positionals.length !== 1) {
    console.log(USAGE);
    return values.help ? 0 : 1;
  }
  const standId = parseLaunchId(positionals[0]);
  const { record } = await verifyLaunch(standId);
  const address = networkAddress();
  const servers = await startServers(address);
  const daemon = daemonClient(record.profile);
  const folder = join(record.profile, 'plugins', SLUG);
  try {
    const script = probeScript(address, servers.ports, daemon.port);
    servers.named.control = `<!doctype html><script>window.probePage = 'control';</script><script>${script}</script>`;
    servers.probing('control');
    await runControl(`http://${address}:${servers.ports.site}/control`);

    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'plugin.yaml'), manifest(address, servers.ports));
    writeFileSync(join(folder, 'index.html'), '<!doctype html><body>probe<script src="probe.js"></script></body>');
    writeFileSync(join(folder, 'probe.js'), script);
    const [chat] = (await daemon.call('chats')).items ?? (await daemon.call('chats'));
    if (!chat) {
      throw new Error('the stand has no chat to show a plugin in: boot it with --seed');
    }
    const { hash } = await daemon.call(`plugins/${SLUG}`);
    await daemon.call(`plugins/${SLUG}/approve`, 'POST', { hash });
    const pageOf = async () => {
      const { blocks } = await daemon.call(`plugins/for-run/${chat.id}`);
      return blocks.find((block) => block.slug === SLUG).page;
    };
    const src = ({ id, key }) => `/v1/plugin-pages/${id}?key=${key}`;
    const inside = {};
    const probe = async (launchId, name, origin, page) => {
      servers.probing(name);
      inside[name] = await inWindow(launchId, ({ evaluate }) => evaluate(framed(origin + src(page), name)));
      if (inside[name] === null) {
        throw new Error(`the ${name} page did not start`);
      }
    };
    const origin = `http://127.0.0.1:${daemon.port}`;
    const open = await pageOf();
    await probe(standId, 'open', origin, open);
    if (values.phone) {
      await probe(parseLaunchId(values.phone), 'phone', '', open);
    }
    writeFileSync(join(folder, 'plugin.yaml'), `${manifest(address, servers.ports)}# changed since it was approved\n`);
    await probe(standId, 'shut', origin, await pageOf());

    const pages = ['control', 'open', 'shut', ...(values.phone ? ['phone'] : [])];
    const results = Object.fromEntries(
      pages.map((name) => {
        const reached = servers.reached(name);
        return [name, { reached, ...judge(name, reached), ...(inside[name] ? { inside: inside[name] } : {}) }];
      }),
    );
    const isolated = Object.values(inside).every((reads) => Object.values(reads).every((value) => value === 'refused'));
    const ok = isolated && Object.values(results).every(({ extra, missing }) => extra.length + missing.length === 0);
    console.log(JSON.stringify({ ok, results }, null, 2));
    return ok ? 0 : 1;
  } finally {
    await daemon.call(`plugins/${SLUG}`, 'DELETE').catch(() => {});
    rmSync(folder, { recursive: true, force: true });
    servers.close();
  }
}

if (import.meta.filename === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error.message);
      process.exit(error instanceof LaunchRefused ? REFUSED_EXIT_CODE : 1);
    },
  );
}
