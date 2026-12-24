#!/usr/bin/env node
// Whether a beta's release run is started again because GitHub had no Mac for
// it, and with --rerun starts it. Prints retry=true|false, the reason on stderr.
//   node scripts/release/mac-retry.mjs <release run id> [--rerun]
import { execFileSync } from 'node:child_process';

import { runAsScript } from './git.mjs';

export const MAC_JOB = 'Build & attach macOS app';
export const MAX_ATTEMPTS = 10;
const NO_MACHINE = /not acquired by Runner/;

/** `newest` is develop's newest release run in any state; `annotations` are the Mac job's. */
export function retryDecision({ run, newest, job, annotations }) {
  const no = (reason) => ({ retry: false, reason });
  if (run.head_branch !== 'develop' || run.event !== 'push') {
    return no(`it is a ${run.event} run on ${run.head_branch}, not a beta's own release run`);
  }
  if (run.status !== 'completed') {
    return no(`it is ${run.status} again already`);
  }
  if (job?.conclusion !== 'cancelled' || job.runner_name) {
    return no(`its macOS job ${job ? `got a machine or never asked for one (${job.conclusion})` : 'was never created'}`);
  }
  if (!annotations.some(({ message }) => NO_MACHINE.test(message))) {
    return no('its macOS job was cancelled for another reason than a missing machine');
  }
  if (newest.id !== run.id) {
    return no(`release run ${newest.id} (${newest.conclusion ?? newest.status}) is newer`);
  }
  if (run.run_attempt >= MAX_ATTEMPTS) {
    return no(`GitHub had no Mac in any of its ${run.run_attempt} attempts, the limit; build the draft by hand (docs/development.md, Releasing)`);
  }
  return {
    retry: true,
    reason: `GitHub had no Mac for attempt ${run.run_attempt} of ${MAX_ATTEMPTS}, and no release run is newer`,
  };
}

function gh(...args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
}

export function releaseFacts(repo, runId) {
  const read = (path) => JSON.parse(gh(`repos/${repo}/${path}`));
  const run = read(`actions/runs/${runId}`);
  const job = read(`actions/runs/${runId}/jobs?per_page=100`).jobs.find(({ name }) => name === MAC_JOB);
  const annotations = job ? read(`check-runs/${job.id}/annotations`) : [];
  const newest = read('actions/workflows/release.yaml/runs?branch=develop&per_page=1').workflow_runs[0];
  return { run, newest, job, annotations };
}

runAsScript(import.meta, ([runId, flag]) => {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!/^\d+$/.test(runId ?? '') || !repo || (flag !== undefined && flag !== '--rerun')) {
    throw new Error('usage: GITHUB_REPOSITORY=<owner/name> mac-retry.mjs <release run id> [--rerun]');
  }
  const { retry, reason } = retryDecision(releaseFacts(repo, runId));
  if (retry && flag === '--rerun') {
    gh('-X', 'POST', `repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`);
    console.error(`::notice::Release run ${runId} started again: ${reason}.`);
  } else {
    console.error(`::notice::Release run ${runId} ${retry ? 'is to be started again' : 'is left alone'}: ${reason}.`);
  }
  console.log(`retry=${retry}`);
});
