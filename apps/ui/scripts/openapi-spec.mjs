/**
 * Resolve the daemon's OpenAPI document and write it to a file.
 *
 * The sibling Geniro web app points `generate:api` at a fixed
 * `http://localhost:5000/swagger-api-json`, but this daemon is local-first: it
 * negotiates its port, mints a fresh bearer token per launch, and token-gates
 * `/swagger-api*`. So the spec is resolved in three steps, first match wins:
 *
 *   1. `GENIRO_SWAGGER_URL` (+ optional `GENIRO_SWAGGER_TOKEN`) — an explicit
 *      override, the closest analogue to the sibling's flow.
 *   2. A throwaway daemon booted from `apps/daemon/dist/main.js` against a
 *      temp userData dir, queried, then shut down — so codegen touches none of
 *      the user's data and needs nothing running.
 *
 * It deliberately does NOT read a daemon that happens to be running. The
 * generated client is committed, so it must describe the daemon in the WORKING
 * TREE; the packaged app on the user's machine can be any older build, and
 * asking it produces a stale client that regenerates clean and hides the very
 * route you just added. Point `GENIRO_SWAGGER_URL` at a live daemon when that
 * is genuinely what you want.
 *
 * Usage: node scripts/openapi-spec.mjs <output-file>
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(UI_DIR, '..', '..');
const DAEMON_ENTRY = join(REPO_ROOT, 'apps', 'daemon', 'dist', 'main.js');
const ELECTRON_BIN = join(REPO_ROOT, 'node_modules', '.bin', 'electron');

/** Give a cold boot room for the schema sync; a warm one is ~1s. */
const BOOT_TIMEOUT_MS = 60_000;
/** The daemon builds the document on this first request. */
const SPEC_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 10_000;

const fetchSpec = async (baseUrl, token) => {
  const res = await fetch(`${baseUrl}/swagger-api-json`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(SPEC_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`GET ${baseUrl}/swagger-api-json → ${res.status}`);
  }
  return await res.json();
};

/**
 * Boot the built daemon under Electron's node, as the app runs it, read the
 * spec, shut it down.
 */
const fromThrowawayDaemon = async () => {
  const userData = mkdtempSync(join(tmpdir(), 'geniro-openapi-'));
  const child = spawn(ELECTRON_BIN, [DAEMON_ENTRY], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      GENIRO_USER_DATA: userData,
      // No GENIRO_PORT: the daemon's own portFallback negotiates a free one if
      // the default is taken, and the pidfile reports what it actually bound.
      GENIRO_PORT: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const stdout = [];
  const stderr = [];
  child.stdout.on('data', (chunk) => stdout.push(String(chunk)));
  child.stderr.on('data', (chunk) => stderr.push(String(chunk)));
  // `close`, not `exit`: only then has every line the daemon wrote been read.
  const closed = new Promise((resolveClosed) => {
    child.on('close', resolveClosed);
  });

  try {
    const port = await new Promise((resolveReady, rejectReady) => {
      const timer = setTimeout(
        () => rejectReady(new Error('daemon did not report ready in time')),
        BOOT_TIMEOUT_MS,
      );
      let buffered = '';
      child.stdout.on('data', (chunk) => {
        buffered += String(chunk);
        const match = buffered.match(/GENIRO_DAEMON_READY (\{.*\})/);
        if (match) {
          clearTimeout(timer);
          resolveReady(JSON.parse(match[1]).port);
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        rejectReady(
          new Error(
            `daemon exited with code ${code}\n${stderr.join('').slice(-2000)}`,
          ),
        );
      });
    });

    const { token } = JSON.parse(
      readFileSync(join(userData, 'daemon.json'), 'utf8'),
    );
    const spec = await fetchSpec(`http://127.0.0.1:${port}`, token).catch(
      async (error) => {
        child.kill('SIGTERM');
        await Promise.race([
          closed,
          sleep(STOP_TIMEOUT_MS, null, { ref: false }),
        ]);
        // The daemon answers a bare 500; its logger writes why to stdout.
        throw new Error(
          [
            error.message,
            stdout.join('').slice(-8000),
            stderr.join('').slice(-2000),
          ].join('\n'),
        );
      },
    );
    console.log(`openapi: read from a throwaway daemon on port ${port}`);
    return spec;
  } finally {
    child.kill('SIGTERM');
    rmSync(userData, { recursive: true, force: true });
  }
};

const resolveSpec = async () => {
  const url = process.env.GENIRO_SWAGGER_URL;
  if (url) {
    const base = url.replace(/\/swagger-api-json\/?$/, '');
    console.log(`openapi: read from GENIRO_SWAGGER_URL (${base})`);
    return await fetchSpec(base, process.env.GENIRO_SWAGGER_TOKEN);
  }
  return await fromThrowawayDaemon();
};

const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/openapi-spec.mjs <output-file>');
  process.exit(1);
}

try {
  const spec = await resolveSpec();
  const operations = Object.values(spec.paths ?? {}).reduce(
    (total, methods) => total + Object.keys(methods).length,
    0,
  );
  writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`);
  console.log(
    `openapi: ${operations} operations, ` +
      `${Object.keys(spec.components?.schemas ?? {}).length} schemas → ${out}`,
  );
} catch (err) {
  console.error(`openapi: could not resolve the daemon spec — ${String(err)}`);
  if (!existsSync(DAEMON_ENTRY)) {
    console.error('Build the daemon first (`pnpm build`), then retry.');
  }
  process.exit(1);
}
