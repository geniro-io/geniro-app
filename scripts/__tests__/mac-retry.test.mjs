import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MAC_JOB, MAX_ATTEMPTS, retryDecision } from '../release/mac-retry.mjs';

const RUN = { id: 51124928247, status: 'completed', conclusion: 'failure', run_attempt: 1, created_at: '2026-12-22T17:36:11Z' };
const NO_MACHINE = [
  { annotation_level: 'failure', message: 'The job was not acquired by Runner of type hosted even after multiple attempts' },
  { annotation_level: 'notice', message: 'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.' },
];
const JOB = { id: 7, name: MAC_JOB, conclusion: 'cancelled', runner_id: 0, runner_name: '' };
const BETA = { tag: 'v1.450.0-beta.88', run: RUN, job: JOB, annotations: NO_MACHINE, published: false };
const NOTHING_RELEASED = { id: 51127863998, status: 'completed', conclusion: 'success', run_attempt: 1 };
const decide = (beta, runs = [RUN]) => retryDecision({ beta: { ...BETA, ...beta }, runs });

describe('mac-retry decision', () => {
  it('builds the newest beta again when GitHub had no Mac for it', () => {
    assert.equal(decide({}).retry, true);
  });

  it('builds it again when only runs that released nothing are newer', () => {
    assert.equal(decide({}, [NOTHING_RELEASED, RUN]).retry, true);
  });

  it('holds back while any release run waits or runs, the beta itself included', () => {
    for (const status of ['pending', 'queued', 'in_progress']) {
      const { retry, reason } = decide({}, [{ ...NOTHING_RELEASED, status, conclusion: null }, RUN]);
      assert.equal(retry, false);
      assert.match(reason, new RegExp(`51127863998 is ${status}`));
    }
    assert.equal(decide({ run: { ...RUN, status: 'queued', run_attempt: 2 } }, []).retry, false);
  });

  it('never uploads over a beta that was built by hand and published', () => {
    assert.equal(decide({ published: true }).retry, false);
  });

  it('stays out once a person has started a release run after the beta, whatever became of it', () => {
    const after = (created_at, conclusion) =>
      retryDecision({ beta: BETA, runs: [RUN], byHand: { id: 5, status: 'completed', conclusion, created_at } }).retry;
    for (const conclusion of ['cancelled', 'failure', 'success']) {
      assert.equal(after('2026-12-22T17:40:00Z', conclusion), false, conclusion);
    }
    assert.equal(after('2026-12-22T17:30:00Z', 'cancelled'), true);
  });

  it('leaves a real failure, a finished build, a skipped build and a missing job alone', () => {
    const onMachine = { runner_id: 7, runner_name: 'GitHub Actions 7' };
    for (const job of [
      { ...JOB, ...onMachine, conclusion: 'failure' },
      { ...JOB, ...onMachine, conclusion: 'success' },
      { ...JOB, ...onMachine, conclusion: 'cancelled' },
      { ...JOB, runner_id: null, runner_name: null, conclusion: 'skipped' },
      undefined,
    ]) {
      assert.equal(decide({ job }).retry, false, job?.conclusion);
    }
  });

  it('leaves a build that got no machine for any other reason alone', () => {
    for (const message of [
      'The run was canceled by @someone.',
      'The job was not acquired by Runner of type self-hosted even after multiple attempts',
      "The configuration 'macos-14-arm64-us-default' is not supported",
      'This job failed because of a scheduled macOS 14 runner image brownout.',
    ]) {
      const cause = { annotation_level: 'failure', message };
      assert.equal(decide({ annotations: [cause] }).retry, false, message);
      assert.equal(decide({ annotations: [...NO_MACHINE, cause] }).retry, false, `${message}, beside a missing machine`);
    }
    assert.equal(decide({ annotations: [] }).retry, false);
    assert.equal(decide({ annotations: NO_MACHINE.slice(1) }).retry, false);
  });

  it('gives up at the attempt limit', () => {
    assert.equal(decide({ run: { ...RUN, run_attempt: MAX_ATTEMPTS - 1 } }).retry, true);
    assert.match(decide({ run: { ...RUN, run_attempt: MAX_ATTEMPTS } }).reason, /the limit/);
  });

  it('gives a build that failed during another pause a pause of its own', () => {
    const after = (waitedFor) => retryDecision({ beta: BETA, runs: [RUN], waitedFor }).retry;
    assert.equal(after('51124928247/1'), true);
    assert.equal(after('51118232405/1'), false);
    assert.equal(after('51124928247/0'), false);
  });

  it('leaves a develop without betas, or a beta without a release run, alone', () => {
    assert.equal(decide({ run: undefined }).retry, false);
    assert.equal(retryDecision({ beta: null, runs: [] }).retry, false);
  });
});

describe('mac-retry command', () => {
  const SCRIPT = fileURLToPath(new URL('../release/mac-retry.mjs', import.meta.url));
  let dir;
  let github;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'geniro mac retry '));
    github = {
      tags: { a9: 'v1.450.0-beta.9', a10: 'v1.450.0-beta.10', s: 'v1.449.0' },
      runs: [
        { ...NOTHING_RELEASED, head_sha: 'docs' },
        { ...RUN, id: 10, head_sha: 'a10' },
        { ...RUN, id: 9, head_sha: 'a9' },
      ],
      published: [],
      denied: false,
    };
    for (const [name, body] of Object.entries({
      git: "console.log(Object.entries(github.tags).map(([sha, tag]) => sha + '\\trefs/tags/' + tag).join('\\n'));",
      gh: `
const path = process.argv.at(-1);
const query = new URLSearchParams(path.split('?')[1]);
const tag = path.split('/releases/tags/')[1];
if (process.argv.includes('POST')) {
  fs.appendFileSync(process.env.STATE + '.posts', path + '\\n');
  const run = github.runs.find(({ id }) => path.includes('/runs/' + id + '/'));
  Object.assign(run, { status: 'queued', run_attempt: run.run_attempt + 1 });
  fs.writeFileSync(process.env.STATE, JSON.stringify(github));
} else if (tag) {
  if (!github.published.includes(tag)) {
    console.error(github.denied ? 'gh: Forbidden (HTTP 403)' : 'gh: Not Found (HTTP 404)');
    process.exit(1);
  }
} else if (path.includes('/annotations')) console.log(${JSON.stringify(JSON.stringify(NO_MACHINE))});
else if (path.includes('/jobs?')) console.log(${JSON.stringify(JSON.stringify({ jobs: [JOB] }))});
else console.log(JSON.stringify({ workflow_runs: github.runs.filter((run) =>
  (!query.has('head_sha') || run.head_sha === query.get('head_sha')) &&
  (!query.has('event') || (run.event ?? 'push') === query.get('event')) &&
  (!query.has('branch') || (run.head_branch ?? 'develop') === query.get('branch'))) }));`,
    })) {
      writeFileSync(
        join(dir, name),
        `#!${process.execPath}\nconst fs = require('node:fs');\nconst github = JSON.parse(fs.readFileSync(process.env.STATE, 'utf8'));\n${body}\n`,
      );
      chmodSync(join(dir, name), 0o755);
    }
    writeFileSync(join(dir, 'state.posts'), '');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const save = () => writeFileSync(join(dir, 'state'), JSON.stringify(github));
  const posts = () => readFileSync(join(dir, 'state.posts'), 'utf8');
  const run = (...args) =>
    execFileSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', STATE: join(dir, 'state') },
    });

  it('starts the newest beta once, though a second retry was waiting too', () => {
    save();
    assert.equal(run(), 'retry=true\nbuild=10/1\n');
    assert.equal(posts(), '');

    assert.equal(run('--rerun', '10/1'), 'retry=true\nbuild=10/1\n');
    assert.equal(run('--rerun', '10/1'), 'retry=false\n');
    assert.equal(posts(), 'repos/o/r/actions/runs/10/rerun-failed-jobs\n');
  });

  it('never falls back to an older beta when the newest one is published', () => {
    github.published = ['v1.450.0-beta.10'];
    save();
    assert.equal(run('--rerun', '9/1'), 'retry=false\n');
    assert.equal(posts(), '');
  });

  it('does not start a beta again whose build by hand a person cancelled, from whichever branch', () => {
    github.runs.unshift({ ...RUN, id: 11, event: 'workflow_dispatch', head_branch: 'main', conclusion: 'cancelled', created_at: '2026-12-22T18:00:00Z' });
    save();
    assert.equal(run(), 'retry=false\n');
    assert.equal(run('--rerun', '10/1'), 'retry=false\n');
    assert.equal(posts(), '');
  });

  it('fails instead of retrying when GitHub does not say whether the beta is published', () => {
    github.denied = true;
    save();
    assert.throws(() => run('--rerun', '10/1'), (err) => err.status === 1 && /^::error::/m.test(err.stderr));
    assert.equal(posts(), '');
  });
});

const workflow = (name) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');

describe('release.yaml, attaching the files', () => {
  const step = workflow('release.yaml').split('- name: Attach artifacts to the release\n')[1].split('\n\n')[0];
  const script = step.split('run: |\n')[1].replaceAll(/^ {10}/gm, '');

  function uploads({ version, attempt, draft }) {
    const dir = mkdtempSync(join(tmpdir(), 'geniro attach '));
    try {
      writeFileSync(
        join(dir, 'gh'),
        `#!/bin/sh\nif [ "$2" = view ]; then echo ${draft}; else echo "$@" >> "$CALLS"; fi\n`,
      );
      chmodSync(join(dir, 'gh'), 0o755);
      writeFileSync(join(dir, 'calls'), '');
      try {
        execFileSync('bash', ['-c', script], {
          cwd: dir,
          stdio: 'ignore',
          env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, CALLS: join(dir, 'calls'), V: version, GITHUB_RUN_ATTEMPT: String(attempt) },
        });
      } catch (err) {
        assert.equal(err.status, 1);
      }
      return readFileSync(join(dir, 'calls'), 'utf8').startsWith(`release upload v${version} `);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('leaves the files of a beta that was published before its run was started again', () => {
    assert.equal(uploads({ version: '1.450.0-beta.88', attempt: 2, draft: false }), false);
    assert.equal(uploads({ version: '1.450.0-beta.88', attempt: 2, draft: true }), true);
  });

  it('uploads as before on a first attempt and for a stable', () => {
    assert.equal(uploads({ version: '1.450.0-beta.88', attempt: 1, draft: false }), true);
    assert.equal(uploads({ version: '1.450.0', attempt: 1, draft: false }), true);
    assert.equal(uploads({ version: '1.450.0', attempt: 2, draft: false }), true);
  });
});

describe('release-mac-retry.yaml', () => {

  it('names the workflow and the job release.yaml has', () => {
    assert.match(workflow('release.yaml'), /^name: Release$/m);
    assert.match(workflow('release-mac-retry.yaml'), /^ {4}workflows: \[Release\]$/m);
    assert.ok(workflow('release.yaml').includes(`    name: ${MAC_JOB}\n`));
  });

  it('asks after every release run on develop, one retry at a time', () => {
    const retry = workflow('release-mac-retry.yaml');
    assert.match(retry, /^ {4}types: \[completed\]\n {4}branches: \[develop\]$/m);
    assert.doesNotMatch(retry, /workflow_run\.conclusion/);
    assert.match(retry, /^concurrency:\n {2}group: \$\{\{ github\.workflow \}\}\n {2}cancel-in-progress: false$/m);
  });
});
