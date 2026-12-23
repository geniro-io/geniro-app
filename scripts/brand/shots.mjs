import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const QRCode = createRequire(
  new URL('../../apps/ui/package.json', import.meta.url),
)('qrcode');

const WEB_PROJECT = 'seed-fixture-stand-board-project-readme-acme-web';
const chat = (slug) => `#/chats/seed-fixture-stand-readme-${slug}`;
const RELEASE_CHAT = '#/chats/5eed0000-0000-4000-8000-000000000003';

const DOCS = 'docs/screenshots';
const SLIDES = 'docs/brand/linkedin/shots';

const MB = 1024 * 1024;
const ago = (now, seconds) =>
  new Date(now.getTime() - seconds * 1000).toISOString();

const proc = (
  pid,
  ppid,
  depth,
  name,
  args,
  cpuPercent,
  mb,
  elapsedSeconds,
  link = 'child',
) => ({
  pid,
  ppid,
  depth,
  link,
  name,
  args,
  cpuPercent,
  rssBytes: Math.round(mb * MB),
  elapsedSeconds,
});

/** One thread's processes: the CLI, two MCP servers it started, and a dev server an agent left running. */
function threadProcesses(now) {
  const processes = [
    proc(
      70755,
      70700,
      0,
      'claude',
      'claude -p --output-format stream-json',
      0.1,
      195.2,
      1260,
      'root',
    ),
    proc(
      70790,
      70755,
      1,
      'npx',
      'npx -y @modelcontextprotocol/server-github',
      0,
      41.3,
      1250,
    ),
    proc(
      70801,
      70790,
      2,
      'github-mcp-server',
      'github-mcp-server stdio',
      0,
      48.9,
      1248,
    ),
    proc(70802, 70801, 3, 'node', 'node dist/index.js', 0, 38.8, 1248),
    proc(70791, 70755, 1, 'npx', 'npx -y @playwright/mcp', 0, 31.6, 1250),
    proc(
      70811,
      70791,
      2,
      'playwright-mcp',
      'playwright-mcp --headless',
      0,
      34.1,
      1247,
    ),
    proc(70812, 70811, 3, 'node', 'node cli.js', 0, 28.4, 1247),
  ];
  const sum = (list, key) => list.reduce((total, p) => total + p[key], 0);
  const detached = [
    proc(
      71440,
      1,
      0,
      'node',
      'node server.mjs --port 5173',
      0,
      42.5,
      1080,
      'group',
    ),
  ];
  return {
    sampledAt: now.toISOString(),
    trees: [
      {
        sessionKey: 'readme-claude',
        memberId: null,
        conversationId: null,
        agentKind: 'claude',
        cwd: '/tmp/acme/acme-web',
        rootPid: 70755,
        processes,
        cpuPercent: sum(processes, 'cpuPercent'),
        rssBytes: sum(processes, 'rssBytes'),
      },
    ],
    detached,
    monitors: [],
    processes: processes.length + detached.length,
    cpuPercent: sum([...processes, ...detached], 'cpuPercent'),
    rssBytes: sum([...processes, ...detached], 'rssBytes'),
    unavailableReason: null,
  };
}

const figures = (processes, cpuPercent, mb) => ({
  processes,
  cpuPercent,
  rssBytes: Math.round(mb * MB),
});

/** The title bar's usage meter: three working threads and Geniro itself. */
function appProcesses(now) {
  const thread = (slug, title, agentKinds, mb) => ({
    runId: `seed-fixture-stand-readme-${slug}`,
    title,
    agentKinds,
    agents: 1,
    detachedProcesses: 0,
    figures: figures(1, 0, mb),
  });
  return {
    sampledAt: now.toISOString(),
    threads: [
      thread(
        'security',
        'Security review of the checkout flow',
        ['claude'],
        52.1,
      ),
      thread('bundle-size', 'Track the renderer bundle size', ['codex'], 52.1),
      thread(
        'offline-cache',
        'Pick a store for the offline cache',
        ['cursor'],
        52.1,
      ),
    ],
    geniro: figures(7, 0, 1085),
    leftover: null,
    total: figures(10, 0, 1241),
    unavailableReason: null,
    kept: { sessions: 3, limit: 6, automatic: true, threads: [] },
  };
}

const RUN_PROCESSES = {
  url: '/v1/chats/[^/]+/processes(\\?|$)',
  pattern: '*/v1/chats/*/processes*',
  body: (_real, now) => threadProcesses(now),
};
const APP_PROCESSES = {
  url: '/v1/chats/processes(\\?|$)',
  pattern: '*/v1/chats/processes*',
  body: (_real, now) => appProcesses(now),
};

const healthy = (member) => ({
  ...member,
  status: 'ok',
  checking: false,
  problems: [],
});

/** A stand's agents are stubs that list no models, so the seed's models are named here. */
const README_MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', source: 'cli' },
  { id: 'gpt-5.5', label: 'GPT-5.5', source: 'cli' },
  { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol', source: 'cli' },
];

/**
 * A stand's members are checked against this Mac's own CLI logins and MCP
 * servers, which are the user's and never belong in a picture.
 */
export const ALWAYS_MOCKED = [
  {
    url: '/v1/teams/[^/]+/health(\\?|$)',
    pattern: '*/v1/teams/*/health*',
    body: (real) => ({
      ...real,
      blocking: false,
      team: [],
      members: real.members.map(healthy),
    }),
  },
  {
    url: '/v1/teams/[^/]+/members/[^/]+/health(\\?|$)',
    pattern: '*/v1/teams/*/members/*/health*',
    body: healthy,
  },
  {
    url: '/v1/agents/vocabulary(\\?|$)',
    pattern: '*/v1/agents/vocabulary*',
    body: (real) => ({ ...real, models: README_MODELS }),
  },
];

/** A whole turn: the user's message, the card the agent answered with, and the turn's end. */
const turn = (card) => [
  '[data-slot="user-message"]',
  `[data-slot="${card}"]`,
  '[data-slot="turn-end"]',
];

const unscroll = `document.querySelectorAll('main *').forEach((e) => { if (e.scrollLeft > 0) e.scrollLeft = 0; })`;

const sidePanel = [
  {
    eval: `(() => { const b = document.querySelector('button[aria-label="Side panel"]'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); })()`,
  },
  { text: 'Agents' },
];

const SYNTHETIC_HOST = 'acme-mac.local';
const SYNTHETIC_ADDRESS = '192.168.1.24';
const QUIET_ZONE_MODULES = 4;

/** The same symbol the app's QrCode draws, for a value of our choosing. */
function qrSymbol(value) {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
  let d = '';
  for (let row = 0; row < modules.size; row += 1)
    for (let col = 0; col < modules.size; col += 1)
      if (modules.get(row, col)) d += `M${col},${row}h1v1h-1z`;
  return { d, dimension: modules.size + QUIET_ZONE_MODULES * 2 };
}

/**
 * Remote access spells out this Mac's own name and LAN address, and its QR
 * code encodes them: swap both for made-up ones before the picture is taken.
 */
async function maskRemoteAccess({ evaluate }) {
  const port = await evaluate(
    `(document.querySelector('main').innerText.match(/\\.local:(\\d+)/) ?? [])[1] ?? null`,
  );
  if (!port) throw new Error('remote access shows no .local link');
  const { d, dimension } = qrSymbol(`http://${SYNTHETIC_HOST}:${port}`);
  await evaluate(`(() => {
    const main = document.querySelector('main');
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      node.textContent = node.textContent
        .replace(/http:\\/\\/[^\\s/:]+\\.local:/g, 'http://${SYNTHETIC_HOST}:')
        .replace(/http:\\/\\/\\d+\\.\\d+\\.\\d+\\.\\d+:/g, 'http://${SYNTHETIC_ADDRESS}:');
    }
    const svg = main.querySelector('svg[role="img"][viewBox]');
    if (!svg) throw new Error('no QR code on the page');
    svg.setAttribute('viewBox', '0 0 ${dimension} ${dimension}');
    svg.removeAttribute('aria-label');
    svg.querySelector('rect').setAttribute('width', '${dimension}');
    svg.querySelector('rect').setAttribute('height', '${dimension}');
    svg.querySelector('path').setAttribute('d', '${d}');
  })()`);
}

const remoteSwitch = `main [role="switch"]`;

const noSidePanel = [
  {
    eval: `(() => { const b = document.querySelector('button[aria-label="Side panel"]'); if (b && b.getAttribute('aria-pressed') === 'true') b.click(); })()`,
  },
];

const darkTheme = [
  { go: '#/settings/general' },
  { waitText: 'Appearance' },
  { text: 'Dark' },
];
const lightTheme = [
  { go: '#/settings/general' },
  { waitText: 'Appearance' },
  { text: 'Light' },
];

const SLIDE_SPEC = JSON.parse(
  readFileSync(
    new URL('../../docs/brand/linkedin/slides.json', import.meta.url),
    'utf8',
  ),
);

/**
 * A piece of the app for a LinkedIn slide: the box around the given matches,
 * cut to `limit`, shot at the scale slide.html enlarges it from.
 */
const slide = (name, view, steps, selector, pad = 0, limit) => ({
  name: `slide-${name}`,
  out: `${SLIDES}/${name}.png`,
  view: { ...view, scale: SLIDE_SPEC.shotScale },
  steps,
  clip: { selector, pad, limit },
});

/** Ticks a recommendation of an open analysis, whatever it showed before. */
const tick = (id) => {
  const box = `[data-slot="recommendation-row"] button[aria-label^="${id} "]`;
  return [
    { eval: `document.querySelector('${box}[aria-pressed="false"]')?.click()` },
    { waitFor: `${box}[aria-pressed="true"]` },
  ];
};

const BESIDE_PANEL = { width: 1024, height: 900 };
const DESK = { width: 1100, height: 900 };
const NARROW_DESK = { width: 700, height: 900 };
const FULL_WIDTH_PANEL = { width: 480, height: 1000 };
const slot = (name, nth) =>
  `[data-slot="${name}"]${nth === undefined ? '' : `@${nth}`}`;

const SLIDE_SHOTS = [
  slide(
    'team-run',
    BESIDE_PANEL,
    [
      { go: chat('saved-searches') },
      { waitText: 'Both halves fit together' },
      ...sidePanel,
    ],
    [slot('stage-change', 0), slot('block-body', 0), slot('stage-change', 1)],
    [12, 0, 25, 12],
    { width: 384 },
  ),
  slide(
    'chat',
    DESK,
    [
      { go: '#/chats' },
      { click: '[data-slot="new-chat-button"]' },
      { waitText: 'What are we building?' },
      { click: '[data-slot="who-chip"]' },
      { waitFor: '[data-slot="popover-panel"]' },
    ],
    [slot('who-chip'), slot('popover-panel')],
    [10, 0, 10, 0],
  ),
  slide(
    'member',
    NARROW_DESK,
    [{ go: '#/teams/dev-team' }, { waitFor: '[data-slot="person-card"]' }],
    [slot('person-grid'), slot('settings-panel')],
    [8, 8, 8, 8],
  ),
  slide(
    'team',
    FULL_WIDTH_PANEL,
    [
      { go: chat('saved-searches') },
      { waitText: 'Both halves fit together' },
      ...sidePanel,
    ],
    [slot('agent-head', 0), slot('agent-head', 3)],
    [4, 8, 4, 8],
  ),
  slide(
    'board',
    DESK,
    [
      { go: `#/tasks/${WEB_PROJECT}` },
      { waitText: 'Release dashboard for v2.4' },
    ],
    [slot('tasks-view')],
    0,
    { width: 500, height: 398 },
  ),
  slide(
    'command-center',
    DESK,
    [
      { go: '#/command-center' },
      { waitText: 'Manager' },
      { click: '[data-slot="command-center-chat-toggle"]' },
      { waitText: 'Needs your approval' },
      { pause: 1500 },
    ],
    [slot('command-center-chat')],
    0,
    { height: 414 },
  ),
  slide(
    'stats',
    DESK,
    [{ go: '#/stats' }, { waitText: 'Where it went' }],
    [slot('kpi-tile', 0), slot('kpi-tile', 1), slot('figure-block', 0)],
    [8, 0, 8, 8],
    { width: 498, height: 406 },
  ),
  slide(
    'fixes',
    NARROW_DESK,
    [
      { go: chat('analysis-release-notes') },
      { waitText: 'Where the time goes' },
      { scrollTo: 'Recommendations', top: 220 },
      ...tick('W-1'),
      { hover: [10, 890] },
    ],
    [slot('recommendation-row', 0), slot('recommendations-footer', 0)],
    [60, 8, 12, 8],
  ),
  {
    name: 'slide-phone',
    out: `${SLIDES}/phone.png`,
    view: {
      width: 393,
      height: 852,
      scale: SLIDE_SPEC.shotScale,
      mobile: true,
    },
    steps: [
      { go: '#/command-center' },
      { waitText: 'Manager' },
      { pause: 2000 },
    ],
  },
];

/**
 * Every picture the README, docs/features and the LinkedIn slides use, in the
 * order shoot.mjs takes them; the practice goes last and removes its sample
 * threads afterwards. A shot is the viewport, or with `clip` the box
 * around the smallest visible match of each of its selectors (`css@n`: the
 * n-th), grown by `pad` and cut to `limit`.
 */
export const SHOTS = [
  {
    name: 'command-center',
    out: `${DOCS}/command-center.png`,
    steps: [
      { go: '#/command-center' },
      { waitText: 'Manager' },
      { pause: 2000 },
    ],
  },
  {
    name: 'stats',
    out: `${DOCS}/stats.png`,
    steps: [{ go: '#/stats' }, { waitText: 'Where it went' }],
  },
  {
    name: 'tasks-board',
    out: `${DOCS}/tasks-board.png`,
    steps: [
      { go: `#/tasks/${WEB_PROJECT}` },
      { waitText: 'Release dashboard for v2.4' },
      { text: 'Release dashboard for v2.4' },
      { eval: unscroll },
    ],
  },
  {
    name: 'team-page',
    out: `${DOCS}/team-page.png`,
    steps: [
      { go: '#/teams/dev-team' },
      { waitFor: '[data-slot="person-card"]' },
    ],
  },
  {
    name: 'team-member',
    out: `${DOCS}/team-member.png`,
    steps: [
      { go: '#/teams/dev-team' },
      { waitFor: '[data-slot="person-card"]' },
      { click: 'button[aria-label="Open Ada"]' },
      { hover: [1100, 20] },
    ],
  },
  {
    name: 'team-stages',
    out: `${DOCS}/team-stages.png`,
    steps: [
      { go: '#/teams/dev-team' },
      { waitFor: '[data-slot="person-card"]' },
      { click: '[data-section-row="stages"]' },
      { waitFor: '[data-slot="team-stages"]' },
    ],
  },
  {
    name: 'workflow-run',
    out: `${DOCS}/workflow-run.png`,
    steps: [
      { go: chat('saved-searches') },
      { waitText: 'Both halves fit together' },
      ...sidePanel,
    ],
  },
  {
    name: 'chat-transcript',
    out: `${DOCS}/chat-transcript.png`,
    steps: [
      { go: chat('rate-limit') },
      { waitText: 'The limiter is in' },
      ...sidePanel,
    ],
  },
  {
    name: 'theme-dark',
    out: `${DOCS}/theme-dark.png`,
    steps: [
      ...darkTheme,
      { go: chat('offline-cache') },
      { waitText: 'Offline cache store' },
    ],
    after: lightTheme,
  },
  {
    name: 'settings',
    out: `${DOCS}/settings.png`,
    steps: [{ go: '#/settings/general' }, { waitText: 'Appearance' }],
  },
  {
    name: 'sharing',
    out: `${DOCS}/sharing.png`,
    steps: [{ go: '#/settings/sharing' }, { waitText: 'Shared pages' }],
  },
  {
    name: 'remote-access',
    out: `${DOCS}/remote-access.png`,
    steps: [
      { go: '#/settings/remote-access' },
      { click: remoteSwitch },
      { waitText: 'Open on a device' },
      { run: maskRemoteAccess },
      { hover: [1100, 20] },
    ],
    after: [{ go: '#/settings/remote-access' }, { click: remoteSwitch }],
  },
  {
    name: 'run-configs',
    out: `${DOCS}/run-configs.png`,
    steps: [
      { go: '#/chats' },
      { click: '[data-slot="new-chat-button"]' },
      { waitText: 'What are we building?' },
      { click: 'button[aria-label="Saved configurations"]' },
    ],
  },
  {
    name: 'run-waterfall',
    out: `${DOCS}/run-waterfall.png`,
    steps: [
      { go: chat('saved-searches') },
      { waitText: 'Both halves fit together' },
      { text: 'More actions' },
      { text: 'Where the run went' },
      { waitText: 'Where the run went' },
      { hover: [1100, 20] },
    ],
  },
  {
    name: 'processes',
    out: `${DOCS}/processes.png`,
    mocks: [RUN_PROCESSES],
    view: { width: 1440, height: 920 },
    steps: [
      { go: chat('security') },
      { waitText: 'Two of these are real' },
      { text: 'More actions' },
      { text: 'Processes' },
      { waitText: 'server.mjs' },
    ],
    clip: { selector: '[role="dialog"] > div', pad: 0 },
  },
  {
    name: 'app-usage',
    out: `${DOCS}/app-usage.png`,
    mocks: [APP_PROCESSES],
    view: { width: 1440, height: 1100 },
    steps: [
      { go: '#/chats' },
      { click: '[data-slot="app-usage-trigger"]' },
      { waitText: 'Split by thread' },
    ],
    clip: { selector: '[data-slot="popover-panel"]', pad: 0 },
  },
  {
    name: 'chat-artifact',
    out: `${DOCS}/chat-artifact.png`,
    view: { width: 926, height: 648 },
    steps: [
      { go: RELEASE_CHAT },
      { waitFor: '[data-slot="artifact-card"]' },
      { text: 'Open' },
      { waitFor: 'iframe' },
      { pause: 1500 },
    ],
  },
  {
    name: 'chat-chart',
    out: `${DOCS}/chat-chart.png`,
    steps: [
      { go: chat('bundle-size') },
      { waitFor: '[data-slot="chart-card"]' },
      { pause: 800 },
    ],
    clip: { selector: turn('chart-card'), pad: [16, 24, 16, 24] },
  },
  {
    name: 'chat-comparison',
    out: `${DOCS}/chat-comparison.png`,
    steps: [
      { go: chat('offline-cache') },
      { waitFor: '[data-slot="comparison-card"]' },
    ],
    clip: { selector: turn('comparison-card'), pad: [16, 24, 16, 24] },
  },
  {
    name: 'workflow-analysis',
    out: `${DOCS}/workflow-analysis.png`,
    steps: [
      { go: chat('analysis-release-notes') },
      { waitText: 'Where the time goes' },
      { scrollTo: 'Here is where the time and money went', top: 100 },
      { hover: [1100, 20] },
    ],
  },
  {
    name: 'workflow-analysis-fixes',
    out: `${DOCS}/workflow-analysis-fixes.png`,
    steps: [
      { go: chat('analysis-release-notes') },
      { waitText: 'Where the time goes' },
      { scrollTo: 'Recommendations' },
      ...tick('W-1'),
      { hover: [1100, 20] },
    ],
  },
  {
    name: 'member-assessments',
    out: `${DOCS}/member-assessments.png`,
    steps: [
      { go: chat('analysis-docs') },
      { waitText: 'How each member did' },
      { scrollTo: 'How each member did', top: 160 },
    ],
    clip: { selector: '[data-slot="analysis-members"]', pad: 16 },
  },
  {
    name: 'phone-chats',
    out: `${DOCS}/phone-chats.png`,
    view: { width: 393, height: 659, scale: 3, mobile: true },
    steps: [{ go: '#/chats' }, { waitText: 'acme-web' }],
  },
  ...SLIDE_SHOTS,
  {
    name: 'practice',
    out: `${DOCS}/practice.png`,
    steps: [
      { go: '#/settings/general' },
      {
        click:
          'button[title="Make the sample threads and open the practice beside Chats"]',
      },
      { waitFor: '[aria-label="Practice"]' },
      { go: '#/chats' },
      { waitFor: '[aria-label="Practice steps"]' },
    ],
    after: [
      { go: '#/settings/general' },
      { text: 'Remove sample items…' },
      { text: 'Remove sample items' },
    ],
  },
];
