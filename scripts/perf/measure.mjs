#!/usr/bin/env node
// Times each screen request against a profile made by big-db.mjs, with the longest
// stretch the daemon answered nothing else (health pings run beside each request):
//   node scripts/perf/measure.mjs <scratch userData> [name filter]
import { setTimeout as pause } from 'node:timers/promises';

import { assertScratch, BIG_RUN_ID, startDaemon, TEAM_SLUG } from './lib.mjs';

const userData = process.argv[2];
assertScratch(userData);
const only = process.argv[3];

const board = Array.from({ length: 30 }, (_, i) => `perf-team-${i + 1}`).join(
  ',',
);
const run = `/v1/chats/${BIG_RUN_ID}`;
const REQUESTS = [
  ['team page: team', `/v1/teams/${TEAM_SLUG}`],
  ['team page: header figures', `/v1/stats/teams/${TEAM_SLUG}/figures`],
  ['team page: full statistics', `/v1/stats/teams/${TEAM_SLUG}`],
  ['team page: versions', `/v1/stats/team-versions?slug=${TEAM_SLUG}`],
  ['team page: change-with-chat list', `/v1/teams/${TEAM_SLUG}/chats`],
  ['team page: health', `/v1/teams/${TEAM_SLUG}/health?probe=false`],
  ['chat list: chats', '/v1/chats?includeSystem=true'],
  ['chat list: team runs', '/v1/teams/runs'],
  [
    'chat list: board marks',
    `/v1/command-center/board?runIds=${encodeURIComponent(board)}`,
  ],
  ['thread open: first page', `${run}/items?limit=1000&conversation=root`],
  ['thread open: state', `${run}/state`],
  ['thread open: team copy', `/v1/teams/runs/${BIG_RUN_ID}/team`],
  ['thread open: nodes', `/v1/teams/runs/${BIG_RUN_ID}/nodes`],
  [
    'thread open: overview',
    `${run}/overview?parts=${encodeURIComponent('totals,artifacts,timeline')}`,
  ],
  ['thread open: totals', `${run}/totals`],
  ['thread open: outcomes', `${run}/outcomes`],
  ['thread open: team notes', `${run}/team-notes`],
  ['search: chats', '/v1/chats/search?query=daemon'],
];

async function timed(daemon, path) {
  let done = false;
  let longest = 0;
  const pings = (async () => {
    while (!done) {
      const sent = performance.now();
      await fetch(`${daemon.base}/health/check`);
      longest = Math.max(longest, performance.now() - sent);
      await pause(10);
    }
  })();
  const started = performance.now();
  const answer = await fetch(`${daemon.base}${path}`, {
    headers: daemon.headers,
  });
  const body = await answer.arrayBuffer();
  const bytes = body.byteLength;
  const ms = performance.now() - started;
  done = true;
  await pings;
  if (!answer.ok) {
    console.error(
      path,
      answer.status,
      new TextDecoder().decode(body).slice(0, 200),
    );
  }
  return {
    status: answer.status,
    ms: Math.round(ms),
    blocked: Math.round(longest),
    bytes,
  };
}

const daemon = await startDaemon(userData, 47999);
try {
  await pause(20_000);
  console.log(
    '| request | status | first ms | first block ms | again ms | again block ms | KB |',
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const [name, path] of REQUESTS.filter(
    ([name]) => only === undefined || name.includes(only),
  )) {
    const first = await timed(daemon, path);
    const again = await timed(daemon, path);
    console.log(
      `| ${name} | ${first.status} | ${first.ms} | ${first.blocked} | ${again.ms} | ${again.blocked} | ${Math.round(again.bytes / 1024)} |`,
    );
  }
} finally {
  await daemon.stop();
}
