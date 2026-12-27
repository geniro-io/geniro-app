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

const PROPOSAL_ID = '5e6f0c1a-7d1b-4c55-9a53-2f0f6f0c7a10';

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

/** A thread whose `save_plugin` card waits: a page, and a hidden character that gates Approve. */
function writeWaitingProposal(
  em: EntityManager,
  folder: string,
  userDataDir: string,
): void {
  const files = filesOf({
    'plugin.yaml': `name: Release calendar\nfolders: [${JSON.stringify(folder)}]\ncommand: cat deploys.json\npage: index.html\n`,
    'index.html': PAGE,
    'style.css': STYLE,
    'app.js': `${SCRIPT}// Reads\u200b the rows.\n`,
  });
  const sample = deploysSample();
  const copies = join(userDataDir, 'plugins', '.proposals');
  for (const [path, { bytes }] of files) {
    const target = join(copies, PROPOSAL_ID, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  writeFileSync(
    join(copies, `${PROPOSAL_ID}.sample.json`),
    JSON.stringify(sample),
  );
  const proposal: HostPluginProposal = {
    id: PROPOSAL_ID,
    filesHash: pluginFilesHash(files),
    slug: 'release-calendar',
    name: 'Release calendar',
    text: manifestText(files),
    previousText: null,
    baseHash: null,
    command: 'cat deploys.json',
    folders: [folder],
    refreshMinutes: 5,
    timeoutSeconds: 30,
    buttons: [],
    view: null,
    page: 'index.html',
    sites: [],
    files: describePluginFiles(null, files),
    summary: null,
    places: [],
    placesKeptOff: [],
    sample,
  };
  const requestId = fixtureId('stand-plugins-card');
  writeChat(em, {
    id: 'stand-plugins-proposal',
    title: 'Show the release calendar beside the chat',
    minutesAgo: 4,
    cwd: folder,
    items: [
      say('Show the releases as a block here.'),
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
  writeWaitingProposal(em, shop.folder, userDataDir);
  patchSeededRun(em, 'stand-plugins-proposal', {
    projectId: shop.id,
    projectSource: 'folder',
  });
}

/**
 * The plugins of the `plugins` scenario: a page with a site, a row press and a
 * figure, and one plugin for each state a figure can be in.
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
