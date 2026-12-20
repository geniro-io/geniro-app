#!/usr/bin/env node
/**
 * `pnpm full-check`, one step at a time: each `&&` segment of the root
 * `full-check` script runs under `/usr/bin/time -p` with its whole output in
 * its own log file, then the wall and CPU seconds of each step are printed.
 * The wall time of a step moves with whatever else the Mac runs; its CPU time
 * does not, so compare CPU seconds between runs.
 *
 *   node scripts/perf/full-check-steps.mjs [--label <name>] [--out <dir>]
 *
 * Logs and one `timings.jsonl` line per run go to `--out`, by default
 * `$TMPDIR/geniro-full-check-steps`. The exit code is the first failing step's.
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  openSync,
  readFileSync,
  closeSync,
} from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function stepsOf(script) {
  return script.split('&&').map((step) => step.trim());
}

const TIMING = /^real [0-9.]+\nuser ([0-9.]+)\nsys ([0-9.]+)$/;

export function cpuSecondsOf(output) {
  const timing = TIMING.exec(output.trimEnd().split('\n').slice(-3).join('\n'));
  return timing
    ? Number((Number(timing[1]) + Number(timing[2])).toFixed(1))
    : null;
}

function flag(args, name, fallback) {
  const at = args.indexOf(name);
  return at === -1 ? fallback : args[at + 1];
}

function main(args) {
  const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
  const label = flag(args, '--label', 'run');
  const out = flag(args, '--out', join(tmpdir(), 'geniro-full-check-steps'));
  mkdirSync(out, { recursive: true });
  const { scripts } = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  );
  const steps = [];
  const started = Date.now();
  const load = loadavg()[0].toFixed(1);
  let exit = 0;
  for (const [index, command] of stepsOf(scripts['full-check']).entries()) {
    const log = join(out, `${label}.${index}.log`);
    const fd = openSync(log, 'w');
    const at = Date.now();
    const ran = spawnSync('/usr/bin/time', ['-p', 'sh', '-c', command], {
      cwd: root,
      stdio: ['ignore', fd, fd],
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    closeSync(fd);
    const wallSeconds = Number(((Date.now() - at) / 1000).toFixed(1));
    const cpuSeconds = cpuSecondsOf(readFileSync(log, 'utf8'));
    steps.push({ command, wallSeconds, cpuSeconds, exit: ran.status, log });
    if (ran.status !== 0) {
      exit = ran.status ?? 1;
      break;
    }
  }
  const run = {
    label,
    at: new Date().toISOString(),
    loadAtStart: load,
    wallSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    cpuSeconds: steps.every((step) => step.cpuSeconds !== null)
      ? Number(steps.reduce((sum, step) => sum + step.cpuSeconds, 0).toFixed(1))
      : null,
    steps,
  };
  appendFileSync(join(out, 'timings.jsonl'), `${JSON.stringify(run)}\n`);
  for (const step of steps) {
    console.log(
      `${String(step.wallSeconds).padStart(7)}s wall ${String(step.cpuSeconds ?? 'n/a').padStart(7)}s cpu  exit ${step.exit}  ${step.command}`,
    );
  }
  console.log(
    `${String(run.wallSeconds).padStart(7)}s wall ${String(run.cpuSeconds ?? 'n/a').padStart(7)}s cpu  (load ${load} at start)  logs: ${out}`,
  );
  return exit;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
