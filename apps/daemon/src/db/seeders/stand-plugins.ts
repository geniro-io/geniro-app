import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import {
  HOST_PLUGIN_TOOL,
  type HostPluginProposal,
} from '../../v1/agents/chat.types';
import { pluginCardInput } from '../../v1/agents/utils/host-plugin';
import { serializePendingQuestion } from '../../v1/agents/utils/pending-question';
import {
  manifestText,
  PluginStoreService,
  withManifest,
} from '../../v1/plugins/services/plugin-store.service';
import {
  describeAgent,
  type PluginToolsSnapshot,
  stepsKey,
} from '../../v1/plugins/utils/plugin-agent';
import {
  type PluginFiles,
  pluginFilesHash,
} from '../../v1/plugins/utils/plugin-folder';
import { describePluginFiles } from '../../v1/plugins/utils/plugin-review';
import {
  patchSeededRun,
  standProjectFolder,
  writeBoardProject,
} from './stand-seed-helpers';
import {
  fixtureId,
  reply,
  say,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

const COLLECT = `import { appendFileSync, readFileSync } from 'node:fs';

const deploys = JSON.parse(readFileSync('deploys.json', 'utf8'));
const good = deploys.filter((deploy) => deploy.ok).length;
const live = deploys.find((deploy) => deploy.live);
const days = Array.from({ length: 14 }, (_, day) => [
  deploys.filter((deploy) => deploy.day === day && deploy.ok).length,
  deploys.filter((deploy) => deploy.day === day && !deploy.ok).length,
]);
appendFileSync('runs.log', new Date().toISOString() + ' ' + process.cwd() + '\\n');
console.log(
  JSON.stringify({
    rate: Math.round((100 * good) / deploys.length) + '%',
    health: good / deploys.length > 0.75 ? 'ok' : 'warning',
    now: 'live ' + live.id + ' · ' + live.ago,
    days,
    deploys,
  }),
);
`;

const ROLLBACK = `import { readFileSync, writeFileSync } from 'node:fs';

const deploys = JSON.parse(readFileSync('deploys.json', 'utf8'));
const id = process.env.PLUGIN_ID;
for (const deploy of deploys) {
  deploy.live = deploy.id === id;
}
writeFileSync('deploys.json', JSON.stringify(deploys, null, 2));
console.log('Rolled back to ' + id + ' in ' + process.cwd() + ': ' + process.env.PLUGIN_NOTE);
`;

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <header>
      <b id="rate">–</b>
      <span>of deploys went well in 14 days</span>
    </header>
    <div id="chart" role="img" aria-label="Deploys by day"></div>
    <div class="filter">
      <label for="only">Show</label>
      <select id="only">
        <option value="all">All deploys</option>
        <option value="failed">Failed only</option>
      </select>
    </div>
    <ul id="rows"></ul>
    <label class="reason" for="reason">Reason for a rollback</label>
    <input id="reason" value="The checkout page is blank" />
    <script src="app.js"></script>
  </body>
</html>
`;

const STYLE = `body { font-size: 13px; }
header { display: flex; align-items: baseline; gap: 8px; }
header b { font-size: 24px; }
header span, .reason, li small { color: var(--geniro-muted); }
#chart { display: flex; align-items: flex-end; gap: 3px; height: 56px; margin: 12px 0; }
#chart i { flex: 1; border-radius: 2px; background: var(--geniro-success); }
#chart i.bad { background: var(--geniro-danger); }
.filter { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
select, input, button {
  font: inherit; color: inherit; background: var(--geniro-surface);
  border: 1px solid var(--geniro-border); border-radius: 6px; padding: 4px 8px;
}
ul { list-style: none; margin: 8px 0; padding: 0; }
li {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
  gap: 8px; padding: 6px 0; border-top: 1px solid var(--geniro-border);
}
li div { min-width: 0; }
li b, li small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reason { display: block; margin: 12px 0 4px; }
#reason { box-sizing: border-box; width: 100%; }
@media (min-width: 640px) { #chart { height: 120px; } }
`;

const SCRIPT = `const byId = (id) => document.getElementById(id);
let shown = null;

function draw() {
  if (!shown) return;
  byId('rate').textContent = shown.rate;
  const most = Math.max(1, ...shown.days.map(([good, bad]) => good + bad));
  byId('chart').replaceChildren(
    ...shown.days.map(([good, bad]) => {
      const bar = document.createElement('i');
      bar.className = bad > good ? 'bad' : '';
      bar.style.height = Math.max(4, (100 * (good + bad)) / most) + '%';
      return bar;
    }),
  );
  const failedOnly = byId('only').value === 'failed';
  byId('rows').replaceChildren(
    ...shown.deploys.flatMap((deploy, row) => {
      if (failedOnly && deploy.ok) return [];
      const line = document.createElement('li');
      const words = document.createElement('div');
      const title = document.createElement('b');
      title.textContent = deploy.id + ' ' + deploy.title;
      const note = document.createElement('small');
      note.textContent = (deploy.live ? 'Live now' : deploy.ok ? 'Went well' : 'Failed') + ' · ' + deploy.ago;
      words.append(title, note);
      line.append(words);
      if (!deploy.live && deploy.ok) {
        const press = document.createElement('button');
        press.textContent = 'Roll back';
        press.dataset.press = 'rollback';
        press.dataset.item = String(row);
        press.dataset.input = 'reason';
        line.append(press);
      }
      return [line];
    }),
  );
}

byId('only').addEventListener('change', draw);
geniro.onData(({ data }) => {
  shown = data;
  draw();
});
`;

const DEPLOYS_MANIFEST = (
  folder: string,
): string => `# What went to production, and a way back.
format: 1
name: Production deploys
folders: [${JSON.stringify(folder)}]
command: node "$GENIRO_PLUGIN_DIR/collect.mjs"
page: index.html
sites:
  - api.github.com
summary:
  value: /rate
  label: succeeded in 14 days
  state: /health
  bars: /days
  text: /now
buttons:
  - id: rollback
    command: node "$GENIRO_PLUGIN_DIR/rollback.mjs"
    confirm: true
    env:
      PLUGIN_ID: /deploys/*/id
      PLUGIN_NOTE: input:reason
`;

const figure = (spec: {
  name: string;
  folders: string[];
  command: string;
  places?: string[];
  label?: string;
}): string =>
  [
    `name: ${spec.name}`,
    `folders: ${JSON.stringify(spec.folders)}`,
    `command: ${JSON.stringify(spec.command)}`,
    'view:',
    '  - { id: root, component: Column, children: [line] }',
    '  - { id: line, component: Text, text: { "@path": /data/line } }',
    'summary:',
    '  value: /value',
    `  label: ${JSON.stringify(spec.label ?? 'now')}`,
    '  state: /state',
    '  text: /line',
    ...(spec.places === undefined
      ? []
      : [`places: ${JSON.stringify(spec.places)}`]),
    '',
  ].join('\n');

const prints = (value: unknown): string =>
  `printf '%s' '${JSON.stringify(value)}'`;

const filesOf = (texts: Record<string, string>): PluginFiles =>
  new Map(
    Object.entries(texts).map(([path, text]) => [
      path,
      { bytes: Buffer.from(text, 'utf8'), executable: false },
    ]),
  );

const DEPLOY_TITLES = [
  'Show the delivery date in the cart',
  'Retry the payment webhook with a growing pause between attempts',
  'Cache the catalogue pages',
  'Drop the old checkout',
  'Fix the address form on small screens',
];

function deployRows(): unknown[] {
  return Array.from({ length: 24 }, (_, row) => ({
    id: `#${482 - row}`,
    title: DEPLOY_TITLES[row % DEPLOY_TITLES.length],
    ago: row === 0 ? '12 min ago' : `${row * 7} h ago`,
    day: 13 - Math.floor((row * 14) / 24),
    ok: row % 5 !== 3,
    live: row === 0,
  }));
}

const shopFolder = (userDataDir: string): string =>
  standProjectFolder(userDataDir, 'plugins-shop');
const billingFolder = (userDataDir: string): string =>
  standProjectFolder(userDataDir, 'plugins-billing');

function deploysSample(): unknown {
  return {
    rate: '79%',
    days: Array.from({ length: 14 }, (_, day) => [
      1 + (day % 3),
      day % 5 === 3 ? 1 : 0,
    ]),
    deploys: deployRows().slice(0, 4),
  };
}

interface WaitingCard {
  proposalId: string;
  chat: string;
  title: string;
  ask: string;
  slug: string;
  files: PluginFiles;
  sample: unknown;
  tools: PluginToolsSnapshot | null;
}

/** A thread whose `save_plugin` card waits, with the copy of the files it is about. */
function writeWaitingCard(
  em: EntityManager,
  folder: string,
  userDataDir: string,
  { proposalId, chat, title, ask, slug, files, sample, tools }: WaitingCard,
): void {
  const copies = join(userDataDir, 'plugins', '.proposals');
  for (const [path, { bytes }] of files) {
    const target = join(copies, proposalId, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  writeFileSync(
    join(copies, `${proposalId}.sample.json`),
    JSON.stringify(sample),
  );
  if (tools !== null) {
    writeFileSync(
      join(copies, `${proposalId}.tools.json`),
      JSON.stringify(tools),
    );
  }
  const read = new PluginStoreService({ pluginsDir: copies }).read({
    files,
    hash: '',
    error: null,
  });
  if (!read.ok) {
    throw new Error(`the seeded plugin ${slug} does not read: ${read.error}`);
  }
  const { plugin } = read;
  const proposal: HostPluginProposal = {
    id: proposalId,
    filesHash: pluginFilesHash(files),
    slug,
    name: plugin.name,
    text: manifestText(files),
    previousText: null,
    baseHash: null,
    command: plugin.command,
    folders: plugin.folders,
    refreshMinutes: plugin.refresh_minutes,
    timeoutSeconds: plugin.timeout_seconds,
    buttons: (plugin.buttons ?? []).map(({ id, command, confirm }) => ({
      id,
      command: command ?? null,
      confirm,
    })),
    view: null,
    page: 'index.html',
    sites: [],
    files: describePluginFiles(null, files),
    summary: null,
    places: [],
    placesKeptOff: [],
    agent: describeAgent(plugin, tools),
    schedule:
      plugin.schedule === undefined
        ? null
        : { ...plugin.schedule, keptOff: false },
    message: plugin.message?.title ?? null,
    sample,
  };
  const requestId = fixtureId(`${chat}-card`);
  writeChat(em, {
    id: chat,
    title,
    minutesAgo: 4,
    cwd: folder,
    items: [
      say(ask),
      reply('Here is the plugin. It waits for your approval.'),
      {
        kind: 'approval_request',
        payload: {
          id: requestId,
          toolName: HOST_PLUGIN_TOOL,
          input: pluginCardInput(proposal),
        },
      },
    ],
    extra: {
      pendingQuestion: serializePendingQuestion({
        kind: 'plugin',
        requestId,
        proposal,
      }),
    },
  });
}

const MAIL_MANIFEST = `name: Morning mail
folders: []
command: echo '{"line":"Reads your mail and tickets on weekdays"}'
page: index.html
buttons:
  - id: check
    agent:
      id: work
      account: Work
      model: haiku
      prompt: prompt.md
      result: result.schema.json
      tools:
        geniro:tickets: [list_issues, get_issue]
        mail: [search_mail]
        chat: [read_channel]
schedule: { press: check, on: true, days: [mon, tue, wed, thu, fri], times: ['08:30'] }
message: { from: check, title: Morning mail, items: /items }
`;

/** The cards that wait: one plugin with a page alone, one that reads MCP servers by itself. */
function waitingCards(folder: string): WaitingCard[] {
  const mail = filesOf({
    'plugin.yaml': MAIL_MANIFEST,
    'index.html': '<!doctype html><p id="line">Morning mail</p>',
    'prompt.md': 'Find up to five things the user must answer today.',
    'result.schema.json': '{"type":"object"}',
  });
  const read = new PluginStoreService({ pluginsDir: folder }).read({
    files: mail,
    hash: '',
    error: null,
  });
  return [
    {
      proposalId: '5e6f0c1a-7d1b-4c55-9a53-2f0f6f0c7a10',
      chat: 'stand-plugins-proposal',
      title: 'Show the release calendar beside the chat',
      ask: 'Show the releases as a block here.',
      slug: 'release-calendar',
      files: filesOf({
        'plugin.yaml': `name: Release calendar\nfolders: [${JSON.stringify(folder)}]\ncommand: cat deploys.json\npage: index.html\n`,
        'index.html': PAGE,
        'style.css': STYLE,
        'app.js': `${SCRIPT}// Reads\u200b the rows.\n`,
      }),
      sample: deploysSample(),
      tools: null,
    },
    {
      proposalId: '9d0b7f52-3c0e-4a7e-8f8b-6b1f5a2c4e21',
      chat: 'stand-plugins-mail',
      title: 'Read my mail each morning',
      ask: 'On weekdays at 8:30 read my mail and tickets and write to me what to do today.',
      slug: 'morning-mail',
      files: mail,
      sample: { line: 'Reads your mail and tickets on weekdays' },
      tools: {
        key: (read.ok ? stepsKey(read.plugin) : null) ?? '',
        readAt: new Date().toISOString(),
        problem: 'chat (Work) needs sign-in',
        steps: {
          'check/work': [
            {
              server: 'geniro:tickets',
              address: null,
              state: 'connected',
              tools: [
                { name: 'list_issues', mark: 'reads' },
                { name: 'get_issue', mark: 'reads' },
                { name: 'save_issue', mark: 'changes' },
              ],
            },
            {
              server: 'mail',
              address: null,
              state: 'connected',
              tools: [
                { name: 'search_mail', mark: 'unmarked' },
                { name: 'send_mail', mark: 'changes' },
              ],
            },
            {
              server: 'chat',
              address: null,
              state: 'needs_sign_in',
              tools: [],
            },
          ],
        },
        checked: [],
      },
    },
  ];
}

const DAY_SUMMARY_MANIFEST = `name: Day summary
folders: []
command: node "$GENIRO_PLUGIN_DIR/show.mjs"
view:
  - { id: root, component: Column, children: [title, rules] }
  - { id: title, component: Text, text: What you said is not needed }
  - { id: rules, component: List, children: { componentId: rule, path: /data/rules } }
  - { id: rule, component: Text, text: { '@path': key } }
summary: { value: /count, label: not needed }
buttons:
  - { id: check, command: node "$GENIRO_PLUGIN_DIR/check.mjs" }
  - id: not_needed
    command: node "$GENIRO_PLUGIN_DIR/rule.mjs"
    env: { PLUGIN_ITEM: /items/*/id }
schedule: { press: check, on: true, days: [mon, tue, wed, thu, fri], times: ['08:30'] }
message:
  from: check
  title: Day summary
  intro: /intro
  items: /items
  buttons: [{ press: not_needed, label: Not needed }]
`;

const SHOW_RULES = `import { readFileSync } from 'node:fs';

const { records } = JSON.parse(readFileSync(process.env.GENIRO_PLUGIN_DATA_FILE, 'utf8'));
const rules = records.filter(({ key }) => key.startsWith('rule:'));
console.log(JSON.stringify({ count: rules.length, rules }));
`;

const SAVE_RULE = `import { appendFileSync } from 'node:fs';

appendFileSync(
  process.env.GENIRO_PLUGIN_SAVE_FILE,
  JSON.stringify({ key: 'rule:' + process.env.PLUGIN_ITEM, value: true, days: 30 }) + '\\n',
);
`;

const DAY_ITEMS = [
  {
    id: 'invoice',
    title: 'Answer the vendor about the March invoice',
    note: 'They ask for the corrected total by Thursday.',
    project: 'Billing',
    link: 'https://mail.example.com/t/1',
    task: 'Draft an answer to the vendor with the corrected March total. Do not send it.',
  },
  {
    id: 'notes',
    title: 'Draft the 1.4 release notes',
    note: 'You promised them to the team for today.',
    project: 'Shop website',
    link: 'https://tickets.example.com/SHOP-14',
    task: 'Write the release notes of 1.4 from the merged pull requests.',
  },
  {
    id: 'migration',
    title:
      'Read the whole migration guide the storage team wrote and decide which of its eleven steps the shop takes before the release',
    note: 'It is long, it waits since Friday, and three teams asked about it again this morning, so an answer today saves them another week of waiting for the same thing.',
    project: 'Shop website',
    link: 'https://documents.storage-team.internal.example.com/guides/migration',
  },
  {
    id: 'link',
    title: 'Check the broken sign-up link',
    note: 'Two people reported it, nobody has answered.',
    link: 'https://chat.example.com/c/2',
    task: 'Find out why the sign-up link on the start page is broken and fix it.',
  },
];

const FIND_ITEMS = `const at = new Date(Date.now() - 15 * 60 * 60 * 1000).toISOString();
const items = ${JSON.stringify(DAY_ITEMS)};
console.log(JSON.stringify({ intro: 'Four things for today.', items: items.map((item) => ({ ...item, at })) }));
`;

/** Two projects and their threads, for the plugins {@link savePlugins} writes. */
export function writePluginThreads(
  em: EntityManager,
  _cwd: string,
  userDataDir: string,
): void {
  const at = new Date();
  const shop = writeBoardProject(
    em,
    {
      key: 'plugins-shop',
      name: 'Shop website',
      taskKey: 'SHOP',
      folder: shopFolder(userDataDir),
      taskCounter: 1,
      autopilotEnabled: false,
    },
    at,
  );
  const billing = writeBoardProject(
    em,
    {
      key: 'plugins-billing',
      name: 'Billing',
      taskKey: 'BILL',
      folder: billingFolder(userDataDir),
      taskCounter: 1,
      autopilotEnabled: false,
    },
    at,
  );
  writeFileSync(
    join(shop.folder, 'deploys.json'),
    JSON.stringify(deployRows(), null, 2),
  );
  for (const [project, id, title] of [
    [shop, 'stand-plugins-cart', 'Show the delivery date in the cart'],
    [shop, 'stand-plugins-catalogue', 'Cache the catalogue pages'],
    [billing, 'stand-plugins-invoice', 'Number invoices per country'],
  ] as const) {
    writeChat(em, {
      id,
      title,
      minutesAgo: 5,
      cwd: project.folder,
      items: [
        say(`${title}.`),
        reply('Done. The change is on its branch, with a test.'),
        turnComplete(),
      ],
    });
    patchSeededRun(em, id, {
      projectId: project.id,
      projectSource: 'folder',
    });
  }
  for (const card of waitingCards(shop.folder)) {
    writeWaitingCard(em, shop.folder, userDataDir, card);
    patchSeededRun(em, card.chat, {
      projectId: shop.id,
      projectSource: 'folder',
    });
  }
}

/**
 * The plugins of the `plugins` scenario: a page with a site, a row press and a
 * figure, one plugin for each state a figure can be in, and one that writes to
 * the manager on a schedule.
 */
export async function savePlugins(userDataDir: string): Promise<void> {
  const store = new PluginStoreService({
    pluginsDir: join(userDataDir, 'plugins'),
  });
  const shop = shopFolder(userDataDir);
  const save = async (slug: string, files: PluginFiles): Promise<string> => {
    const before = await store.get(slug);
    const saved = await store.write(slug, files, {
      baseHash: before?.hash ?? null,
      approve: true,
    });
    return saved.hash;
  };
  await save(
    'deploys',
    filesOf({
      'plugin.yaml': DEPLOYS_MANIFEST(shop),
      'index.html': PAGE,
      'style.css': STYLE,
      'app.js': SCRIPT,
      'collect.mjs': COLLECT,
      'rollback.mjs': ROLLBACK,
    }),
  );
  await save(
    'errors',
    filesOf({
      'plugin.yaml': figure({
        name: 'Errors in production',
        folders: [shop],
        command: prints({ value: 37, state: 'failed', line: 'checkout.pay' }),
        label: 'in the last hour',
      }),
    }),
  );
  await save(
    'mobile-builds',
    filesOf({
      'plugin.yaml': figure({
        name: 'Nightly builds of the mobile application for every store and country',
        folders: [shop],
        command: prints({
          value: '1 234 567',
          state: 'warning',
          line: 'The build for the Swiss store has been waiting for a signature since Friday',
        }),
        places: ['strip'],
      }),
    }),
  );
  await save(
    'uptime',
    filesOf({
      'plugin.yaml': figure({
        name: 'Uptime',
        folders: [shop],
        command: 'echo "the monitor did not answer" >&2; exit 1',
      }),
    }),
  );
  await save(
    'disk',
    filesOf({
      'plugin.yaml': figure({
        name: 'Disk',
        folders: [],
        command: prints({ value: '212 GB', state: 'ok', line: 'free' }),
      }),
    }),
  );
  await save(
    'invoices',
    filesOf({
      'plugin.yaml': figure({
        name: 'Invoices',
        folders: [billingFolder(userDataDir)],
        command: prints({ value: 12, state: 'ok', line: 'sent today' }),
      }),
    }),
  );
  await save(
    'day-summary',
    filesOf({
      'plugin.yaml': DAY_SUMMARY_MANIFEST,
      'show.mjs': SHOW_RULES,
      'rule.mjs': SAVE_RULE,
      'check.mjs': FIND_ITEMS,
    }),
  );
  const backups = filesOf({
    'plugin.yaml': figure({
      name: 'Backups',
      folders: [shop],
      command: prints({ value: 'ok', state: 'ok', line: 'last night' }),
    }),
  });
  const approved = await save('backups', backups);
  await store.write(
    'backups',
    withManifest(
      backups,
      manifestText(backups).replace('last night', 'an hour ago'),
    ),
    { baseHash: approved, approve: false },
  );
}
