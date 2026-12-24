#!/usr/bin/env node
// Whether develop's newest beta is built again because GitHub had no Mac for
// it, and with --rerun starts it, if that is still the build the pause was for.
// Prints retry=true|false and build=<run id>/<attempt>, the reason on stderr.
//   GITHUB_REPOSITORY=<owner/name> node scripts/release/mac-retry.mjs [--rerun <build>]
import { execFileSync } from 'node:child_process';

import { compareVersions } from '../../apps/ui/src/shared/version.ts';
import { BETA_TAG, git, runAsScript } from './git.mjs';

export const MAC_JOB = 'Build & attach macOS app';
export const MAX_ATTEMPTS = 10;
const NO_MACHINE = /not acquired by Runner of type hosted/;

const buildOf = (run) => `${run.id}/${run.run_attempt}`;

/** `beta` is develop's newest beta, or null; `runs` are develop's latest release runs, `byHand` the latest one a person started; `waitedFor` is the build a pause was for. */
export function retryDecision({ beta, runs, byHand, waitedFor }) {
  const no = (reason) => ({ retry: false, reason });
  if (!beta?.run) {
    return no('develop has no beta with a release run');
  }
  const { run, job, annotations, published } = beta;
  if (published) {
    return no('it is published');
  }
  if (byHand && Date.parse(byHand.created_at) > Date.parse(run.created_at)) {
    return no(`a person has started release run ${byHand.id} since; what comes next is theirs`);
  }
  const busy = [run, ...runs].find(({ status }) => status !== 'completed');
  if (busy) {
    return no(`release run ${busy.id} is ${busy.status}; its end asks again`);
  }
  if (job?.conclusion !== 'cancelled' || job.runner_name) {
    return no(`its macOS job ${job ? `got a machine or never asked for one (${job.conclusion})` : 'was never created'}`);
  }
  const causes = annotations.filter(({ annotation_level }) => annotation_level === 'failure');
  if (causes.length === 0 || !causes.every(({ message }) => NO_MACHINE.test(message))) {
    return no('a missing machine is not the only reason its macOS job was cancelled');
  }
  if (run.run_attempt >= MAX_ATTEMPTS) {
    return no(`GitHub had no Mac in any of its ${run.run_attempt} attempts, the limit; build the draft by hand (docs/development.md, Releasing)`);
  }
  if (waitedFor !== undefined && waitedFor !== buildOf(run)) {
    return no(`it failed after the pause for build ${waitedFor} began; its own end asks again`);
  }
  return {
    retry: true,
    reason: `GitHub had no Mac for attempt ${run.run_attempt} of ${MAX_ATTEMPTS}, and no release run waits or runs`,
  };
}

function gh(...args) {
  return execFileSync('gh', ['api', ...args], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function isPublished(repo, tag) {
  try {
    gh(`repos/${repo}/releases/tags/${tag}`);
    return true;
  } catch (err) {
    if (/HTTP 404/.test(err.stderr)) {
      return false;
    }
    throw err;
  }
}

function betaTags() {
  return git(process.cwd(), ['ls-remote', '--tags', 'origin'])
    .split('\n')
    .map((line) => line.split('\t'))
    .map(([sha, ref]) => ({ sha, tag: ref?.replace('refs/tags/', '') }))
    .filter(({ tag }) => BETA_TAG.test(tag))
    .sort((a, b) => compareVersions(b.tag, a.tag));
}

function releaseState(repo) {
  const read = (path) => JSON.parse(gh(`repos/${repo}/actions/${path}`));
  const releaseRuns = (query) => read(`workflows/release.yaml/runs?${query}`).workflow_runs;
  const [newest] = betaTags();
  let beta = null;
  if (newest) {
    const [run] = releaseRuns(`branch=develop&event=push&head_sha=${newest.sha}`);
    const job = run && read(`runs/${run.id}/jobs?per_page=100`).jobs.find(({ name }) => name === MAC_JOB);
    const annotations = job ? JSON.parse(gh(`repos/${repo}/check-runs/${job.id}/annotations`)) : [];
    beta = { tag: newest.tag, run, job, annotations, published: isPublished(repo, newest.tag) };
  }
  const [byHand] = releaseRuns('event=workflow_dispatch&per_page=1');
  return { beta, byHand, runs: releaseRuns('branch=develop&per_page=100') };
}

runAsScript(import.meta, ([flag, waitedFor]) => {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || (flag !== undefined && (flag !== '--rerun' || !waitedFor))) {
    throw new Error('usage: GITHUB_REPOSITORY=<owner/name> mac-retry.mjs [--rerun <build>]');
  }
  const state = releaseState(repo);
  const { retry, reason } = retryDecision({ ...state, waitedFor });
  const name = state.beta?.tag ?? 'The newest beta';
  if (retry && flag === '--rerun') {
    gh('-X', 'POST', `repos/${repo}/actions/runs/${state.beta.run.id}/rerun-failed-jobs`);
    console.error(`::notice::${name} is built again (run ${state.beta.run.id}): ${reason}.`);
  } else {
    console.error(`::notice::${name} ${retry ? 'is to be built again' : 'is left alone'}: ${reason}.`);
  }
  console.log(`retry=${retry}`);
  if (retry) {
    console.log(`build=${buildOf(state.beta.run)}`);
  }
});
