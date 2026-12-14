#!/usr/bin/env node
// Generates a large synthetic profile to time the screen requests against:
//   node scripts/perf/big-db.mjs <scratch userData> [--scale 1]
// Needs the daemon built (pnpm build) and better-sqlite3 rebuilt. Never a real profile.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import {
  assertScratch,
  BIG_RUN_ID,
  REPO,
  startDaemon,
  TEAM_SLUG,
} from './lib.mjs';

const userData = process.argv[2];
assertScratch(userData);
const scaleAt = process.argv.indexOf('--scale');
const scale = scaleAt < 0 ? 1 : Number(process.argv[scaleAt + 1]);
const SIZES = {
  teamRuns: Math.round(750 * scale),
  chats: Math.round(750 * scale),
  snapshotBytes: 220_000,
  teamBytes: 200_000,
  toolCalls: Math.round(1_200_000 * scale),
  turnsPerTeamRun: 130,
  items: Math.round(400_000 * scale),
  bigRootRows: 2500,
  bigCalls: 40,
  bigRowsPerCall: 75,
  tasks: Math.round(800 * scale),
  projects: 6,
};
const MEMBERS = [
  'lead',
  'builder',
  'reviewer',
  'tester',
  'researcher',
  'writer',
];
const TOOLS = [
  'Read',
  'Edit',
  'Bash',
  'Grep',
  'Write',
  'call_agent',
  'await_agent',
];
const WORDS =
  'the daemon team thread request page loads slow index query fix run agent call result file change test build review plan stage'.split(
    ' ',
  );
const DAY = 86_400_000;
const NOW = Date.parse('2026-12-14T12:00:00Z');

let seed = 42;
const rand = (n) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed % n;
};
const words = (count) =>
  Array.from({ length: count }, () => WORDS[rand(WORDS.length)]).join(' ');

/** The columns of `runs` in the order real profiles got them, so a read past a snapshot costs what it does there. */
function runColumnsByHistory() {
  const file = 'apps/daemon/src/v1/runs/entity/run.entity.ts';
  const git = (...args) =>
    execFileSync('git', ['-C', REPO, ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  // git cannot follow a rename and list oldest first at once.
  const log = git('log', '--follow', '--name-only', '--format=@%H', '--', file)
    .split('@')
    .filter(Boolean)
    .map((entry) => entry.trim().split('\n').filter(Boolean))
    .reverse();
  const renamed = new Map([
    ['workflow_id', 'team_id'],
    ['pending_workflow_proposal', 'pending_team_proposal'],
    ['edits_workflow_slug', 'edits_team_slug'],
    ['workflow_instructions', 'team_instructions'],
    ['analysis_workflow_slug', 'analysis_team_slug'],
    ['workflow_snapshot', 'team_snapshot'],
  ]);
  const order = ['id', 'created_at', 'updated_at', 'deleted_at'];
  for (const [hash, path] of log) {
    const source = git('show', `${hash}:${path}`);
    const property =
      /@(?:PrimaryKey|Property)\((?:[^()]|\([^()]*\))*\)\s*(?:\/\*[\s\S]*?\*\/\s*)?(\w+)[!?]?:/g;
    for (const [, name] of source.matchAll(property)) {
      const column = name.replace(
        /[A-Z]/g,
        (letter) => `_${letter.toLowerCase()}`,
      );
      const current = renamed.get(column) ?? column;
      if (!order.includes(current)) {
        order.push(current);
      }
    }
  }
  return order;
}

function reorderRuns(db) {
  const info = db.pragma('table_info(runs)');
  const history = runColumnsByHistory();
  const rank = (column) => {
    const at = history.indexOf(column.name);
    return at < 0 ? history.length + column.cid : at;
  };
  const columns = [...info].sort((a, b) => rank(a) - rank(b));
  const definitions = columns.map(
    (column) =>
      `\`${column.name}\` ${column.type}${column.notnull ? ' not null' : ''}${column.dflt_value === null ? '' : ` default ${column.dflt_value}`}${column.pk ? ' primary key' : ''}`,
  );
  const indexes = db
    .prepare(
      "select sql from sqlite_master where type='index' and tbl_name='runs' and sql is not null",
    )
    .all();
  db.exec(`drop table runs; create table runs (${definitions.join(', ')})`);
  for (const { sql } of indexes) {
    db.exec(sql);
  }
  return columns.map((column) => column.name);
}

function inserterOf(db) {
  const cache = new Map();
  return (table, row) => {
    let entry = cache.get(table);
    if (entry === undefined) {
      entry = {
        info: db.pragma(`table_info(${table})`),
        statements: new Map(),
      };
      cache.set(table, entry);
    }
    const names = entry.info
      .filter(
        (column) =>
          column.name in row || (column.notnull && column.dflt_value === null),
      )
      .map((column) => column.name);
    const key = names.join(',');
    let statement = entry.statements.get(key);
    if (statement === undefined) {
      statement = db.prepare(
        `insert into ${table} (${names.map((name) => `\`${name}\``).join(',')}) values (${names.map(() => '?').join(',')})`,
      );
      entry.statements.set(key, statement);
    }
    statement.run(
      names.map((name) => {
        if (name in row) {
          return row[name];
        }
        const column = entry.info.find((each) => each.name === name);
        return /int|real|num/i.test(column.type) ? 0 : '';
      }),
    );
  };
}

function teamDocument(bytes) {
  const each = Math.ceil(bytes / MEMBERS.length / 6);
  return {
    name: 'Dev Team',
    members: MEMBERS.map((id) => ({
      id,
      name: id,
      agent: 'claude',
      approval: 'auto',
      role: words(20),
      instructions: words(each).slice(
        0,
        Math.floor(bytes / MEMBERS.length) - 400,
      ),
    })),
    triggers: [{ kind: 'first-message', member: 'lead' }],
    instructionBlocks: [],
  };
}

async function createSchemaAndTeam() {
  const daemon = await startDaemon(userData, 47999);
  const answer = await fetch(`${daemon.base}/v1/teams`, {
    method: 'POST',
    headers: { ...daemon.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ team: teamDocument(SIZES.teamBytes) }),
  });
  if (!answer.ok) {
    throw new Error(
      `the team was refused: ${answer.status} ${await answer.text()}`,
    );
  }
  await daemon.stop();
}

function fill(db) {
  const insert = inserterOf(db);
  const profile = db.prepare('select id from profile_identity').get();
  const snapshot = JSON.stringify(teamDocument(SIZES.snapshotBytes));
  const projects = Array.from(
    { length: SIZES.projects },
    (_, i) => `perf-project-${i}`,
  );
  const stamp = (at) => ({ created_at: at, updated_at: at });
  const versions = Array.from({ length: 40 }, (_, i) => `v${i}`);
  db.transaction(() => {
    for (const [index, id] of projects.entries()) {
      insert('projects', {
        id,
        ...stamp(NOW),
        name: `Perf ${index}`,
        folder: `/tmp/perf/${index}`,
        task_key: `P${index}`,
      });
    }
    for (let i = 0; i < SIZES.tasks; i += 1) {
      insert('tasks', {
        id: `perf-task-${i}`,
        ...stamp(NOW - rand(60) * DAY),
        project_id: projects[i % projects.length],
        title: words(8),
        description: words(120),
        status: ['todo', 'in_progress', 'in_review', 'done'][rand(4)],
        position: i,
        number: i + 1,
      });
    }
    const edited = teamDocument(SIZES.teamBytes);
    for (const [index, version] of versions.entries()) {
      const member = edited.members[index % edited.members.length];
      member.instructions = `${member.instructions}\n${words(60)}`;
      insert('team_versions', {
        id: `perf-version-${version}`,
        ...stamp(NOW - (40 - Number(version.slice(1))) * DAY),
        slug: TEAM_SLUG,
        version,
        graph: JSON.stringify(edited),
        first_seen_at: NOW - (40 - Number(version.slice(1))) * DAY,
      });
    }
  })();

  const teamRunIds = [BIG_RUN_ID];
  const chatIds = [];
  for (let i = 1; i < SIZES.teamRuns; i += 1) {
    teamRunIds.push(`perf-team-${i}`);
  }
  for (let i = 0; i < SIZES.chats; i += 1) {
    chatIds.push(`perf-chat-${i}`);
  }
  const perRun = Math.floor(SIZES.items / (teamRunIds.length + chatIds.length));
  const toolPerRun = Math.floor(SIZES.toolCalls / teamRunIds.length);
  let itemNumber = 0;
  const item = (runId, seq, kind, extra = {}) => {
    const text = words(kind === 'message' ? 120 : 200);
    itemNumber += 1;
    insert('items', {
      id: `perf-item-${itemNumber}`,
      ...stamp(NOW - DAY + seq * 10),
      run_id: runId,
      seq,
      kind,
      role: kind === 'message' ? 'assistant' : null,
      payload: JSON.stringify(
        kind === 'message' || kind === 'reasoning'
          ? { text }
          : {
              id: `toolu_${itemNumber}`,
              name: 'Bash',
              input: { command: text },
            },
      ),
      payload_id: kind.startsWith('tool') ? `toolu_${itemNumber}` : null,
      tool_name_lower: kind === 'tool_call' ? 'bash' : null,
      ...extra,
    });
  };
  const runRow = (id, index, team) => {
    const at = NOW - rand(90) * DAY - index;
    insert('runs', {
      id,
      ...stamp(id === BIG_RUN_ID ? NOW : at),
      team_id: team ? TEAM_SLUG : null,
      agent_kind: 'claude',
      status: 'completed',
      title: words(6),
      cwd: `/tmp/perf/${index % projects.length}`,
      project_id: projects[index % projects.length],
      profile_id: profile?.id ?? null,
      team_snapshot: team ? snapshot : null,
      team_base_snapshot: team && index % 2 === 0 ? snapshot : null,
      pull_requests:
        id === BIG_RUN_ID
          ? JSON.stringify(
              Array.from({ length: 16 }, (_, n) => ({
                url: `https://github.com/o/r/pull/${n + 1}`,
                owner: 'o',
                repo: 'r',
                number: n + 1,
              })),
            )
          : null,
      reconciled_through_seq: 1_000_000,
    });
  };
  const teamRun = db.transaction((id, index) => {
    runRow(id, index, true);
    insert('usage_activity', {
      id: `perf-thread-${index}`,
      ...stamp(NOW - rand(90) * DAY),
      kind: 'thread',
      run_id: id,
      occurred_at: NOW - rand(90) * DAY,
      dedup_key: `thread:${id}`,
      team_slug: TEAM_SLUG,
      team_version: versions[index % versions.length],
      metrics_ledger: 1,
    });
    for (let turn = 1; turn <= SIZES.turnsPerTeamRun; turn += 1) {
      insert('usage_events', {
        id: `perf-usage-${index}-${turn}`,
        ...stamp(NOW - rand(90) * DAY),
        run_id: id,
        member_id: MEMBERS[rand(MEMBERS.length)],
        seq: turn * 7,
        occurred_at: NOW - rand(90) * DAY,
        agent_kind: 'claude',
        model: 'claude-sonnet',
        team_name: 'Dev Team',
        cost_usd: rand(100) / 100,
        duration_ms: rand(120_000),
        input_tokens: rand(10_000),
        output_tokens: rand(5_000),
      });
    }
    for (let call = 1; call <= toolPerRun; call += 1) {
      insert('tool_call_events', {
        id: `perf-tool-${index}-${call}`,
        ...stamp(NOW - rand(90) * DAY),
        run_id: id,
        seq: call,
        occurred_at: NOW - rand(90) * DAY,
        team_slug: TEAM_SLUG,
        member_id: MEMBERS[rand(MEMBERS.length)],
        agent_kind: 'claude',
        tool: TOOLS[rand(TOOLS.length)],
        mcp_server: rand(4) === 0 ? 'geniro' : null,
        ok: rand(20) === 0 ? 0 : 1,
        duration_ms: rand(5_000),
      });
    }
  });
  teamRunIds.forEach((id, index) => teamRun(id, index));
  const chat = db.transaction((id, index) => {
    runRow(id, index, false);
  });
  chatIds.forEach((id, index) => chat(id, SIZES.teamRuns + index));
  const background = db.transaction((id) => {
    for (let seq = 1; seq <= perRun; seq += 1) {
      item(
        id,
        seq,
        ['message', 'tool_call', 'tool_result', 'reasoning'][seq % 4],
      );
    }
  });
  [...teamRunIds.slice(1), ...chatIds].forEach((id) => background(id));
  db.transaction(() => {
    let seq = 0;
    for (let i = 0; i < SIZES.bigRootRows; i += 1) {
      seq += 1;
      item(
        BIG_RUN_ID,
        seq,
        ['message', 'tool_call', 'tool_result', 'reasoning'][i % 4],
        { member_id: 'lead' },
      );
    }
    for (let call = 0; call < SIZES.bigCalls; call += 1) {
      const callId = `call-${call + 1}`;
      seq += 1;
      item(BIG_RUN_ID, seq, 'call_started', {
        member_id: 'lead',
        call_id: callId,
        payload: JSON.stringify({
          callId,
          callee: 'builder',
          message: words(200),
        }),
      });
      for (let row = 0; row < SIZES.bigRowsPerCall; row += 1) {
        seq += 1;
        item(
          BIG_RUN_ID,
          seq,
          ['message', 'tool_call', 'tool_result'][row % 3],
          { member_id: 'builder', in_call: callId },
        );
      }
      seq += 1;
      item(BIG_RUN_ID, seq, 'call_result', {
        member_id: 'lead',
        call_id: callId,
        payload: JSON.stringify({ callId, result: words(300) }),
      });
    }
  })();
  db.prepare(
    'update runs set reconciled_through_seq = (select coalesce(max(seq), 0) from items where items.run_id = runs.id)',
  ).run();
}

await createSchemaAndTeam();
const file = join(userData, 'geniro.db');
const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = OFF');
const columns = reorderRuns(db);
console.log('runs columns:', columns.join(' '));
fill(db);
db.pragma('wal_checkpoint(TRUNCATE)');
db.close();
console.log('database bytes:', statSync(file).size);
