const L = require('./lib.cjs');
const { ic, btn, tabsP, dlg } = L;
const q = () => '<span class="s11-q">' + ic('circle-help', 'xs') + '</span>';
const lead = (t) => '<p class="s11-lead">' + t + '</p>';
const row = (label, desc, ctl, o) => {
  o = o || {};
  return (
    '<div class="s11-r' +
    (o.cls ? ' ' + o.cls : '') +
    '"><div class="s11-rt"><div class="l"><span>' +
    label +
    '</span>' +
    (o.noq ? '' : q()) +
    (o.tag || '') +
    '</div>' +
    (desc ? '<div class="d">' + desc + '</div>' : '') +
    (o.under || '') +
    '</div>' +
    (ctl ? '<div class="s11-rc">' + ctl + '</div>' : '') +
    '</div>'
  );
};
const grp = (title, note, rows, o) => {
  o = o || {};
  return (
    '<div class="s11-g"><div class="s11-gh"><b>' +
    title +
    '</b>' +
    (o.n ? '<span class="n">' + o.n + '</span>' : '') +
    (o.act ? '<span class="act">' + o.act + '</span>' : '') +
    '</div>' +
    (note ? '<p class="s11-gn">' + note + '</p>' : '') +
    '<div class="blk s11-b">' +
    rows.join('') +
    '</div></div>'
  );
};
const blk = (rows) => '<div class="blk s11-b">' + rows.join('') + '</div>';
const sw = (on, dis) =>
  '<span class="sw' + (on ? ' on' : '') + (dis ? ' dis' : '') + '"></span>';
const sel = (v, w, cls) =>
  '<span class="s11-sel ' +
  (cls || '') +
  '"' +
  (w ? ' style="width:' + w + 'px;max-width:none"' : '') +
  '><span class="tr">' +
  v +
  '</span>' +
  ic('chevron-down', 'xs') +
  '</span>';
const step = (v) =>
  '<span class="s11-step"><span>' +
  ic('minus', 'xs') +
  '</span><b>' +
  v +
  '</b><span>' +
  ic('plus', 'xs') +
  '</span></span>';
const unit = (t) => '<span class="s11-u">' + t + '</span>';
const seg = (opts, on) =>
  '<span class="seg3">' +
  opts
    .map((o) => '<span class="' + (o === on ? 'on' : '') + '">' + o + '</span>')
    .join('') +
  '</span>';
const st = (tone, text) =>
  '<span class="s11-st ' +
  (tone ? 's11t-' + tone : '') +
  '"><i></i>' +
  text +
  '</span>';
const ta = (text, lines, ph) =>
  '<div class="s11-ta' +
  (ph ? ' ph' : '') +
  '" style="min-height:' +
  (lines * 20 + 18) +
  'px">' +
  text +
  '</div>';
const inp = (v, w, cls) =>
  '<span class="s11-in ' +
  (cls || '') +
  '" style="width:' +
  (w || 160) +
  'px">' +
  v +
  '</span>';
const tag = (t) => '<span class="p8-tag">' + t + '</span>';
const warn = (t) => '<span class="warnp">' + t + '</span>';
const ib = (i) => '<span class="a-ib">' + ic(i, 's') + '</span>';
const find = (t) =>
  '<div class="find">' +
  ic('search', 's') +
  '<span class="tr">' +
  t +
  '</span></div>';
const emp = (icon, title, text, act) =>
  '<div class="emp6">' +
  ic(icon, 'l fa') +
  '<b>' +
  title +
  '</b><span style="max-width:380px;line-height:1.5">' +
  text +
  '</span>' +
  (act || '') +
  '</div>';
const agent = (icon, name, ver, status, o) => {
  o = o || {};
  return (
    '<div class="s11-ag' +
    (o.att ? ' s11-att' : '') +
    '"><span class="s11-ai">' +
    ic(icon, 's') +
    '</span><span class="nm">' +
    name +
    '</span><span class="ver">' +
    ver +
    '</span><span class="r">' +
    status +
    (o.act || '') +
    ic(o.open ? 'chevron-up' : 'chevron-down', 's fa') +
    '</span></div>' +
    (o.open ? o.body : '')
  );
};
const cf = (colour, name, dir, right) =>
  '<div class="s11-cf"><i class="cd" style="background:' +
  colour +
  '"></i><span style="font-weight:500;white-space:nowrap">' +
  name +
  '</span><span class="p">' +
  dir +
  '</span><span class="r">' +
  right +
  '</span></div>';
const claudeBody =
  '<div class="s11-agx">' +
  cf(
    '#7ba4d8',
    'Personal',
    '~/.claude',
    tag('Default setup') + ic('ellipsis', 's fa'),
  ) +
  cf(
    '#b294d3',
    'Work',
    '~/.claude-work',
    st('att', 'Not signed in') + btn('Sign in', 's'),
  ) +
  '<div class="row" style="gap:16px;margin-top:4px;flex-wrap:wrap"><span class="s11-lnk">' +
  ic('plus', 's') +
  'Sign in to a new configuration</span><span class="s11-lnk">' +
  ic('folder-plus', 's') +
  'Add existing folder</span></div></div>';

const agents = () => ({
  lead: lead(
    'The coding agents Geniro runs for you, and how long they stay ready.',
  ),
  list: grp(
    'Agents',
    '',
    [
      agent('bot', 'claude', '2.1.332 (Claude Code)', st('ok', 'Ready'), {
        open: true,
        body: claudeBody,
      }),
      agent(
        'square-terminal',
        'cursor',
        '2026.11.22-e9042b2',
        st('ok', 'Ready'),
      ),
      agent(
        'code',
        'codex',
        'codex-cli 0.172.0',
        st('', 'Update available · 0.173.0'),
        { act: btn('Update', 's') },
      ),
    ],
    { act: btn('Re-check', 'g', 'refresh-cw') },
  ),
  listShort: grp(
    'Agents',
    '',
    [
      agent('bot', 'claude', '2.1.332', st('ok', 'Ready')),
      agent('square-terminal', 'cursor', '2026.11.22', st('ok', 'Ready')),
      agent('code', 'codex', '0.172.0', st('att', 'Not signed in'), {
        att: true,
      }),
    ],
    { act: btn('Re-check', 'g', 'refresh-cw') },
  ),
  states: blk([
    agent('bot', 'claude', '2.1.332 (Claude Code)', st('ok', 'Ready')),
    agent(
      'square-terminal',
      'cursor',
      '2026.11.22-e9042b2',
      st('', 'Update available · 2026.11.28'),
      { act: btn('Update', 's') },
    ),
    agent(
      'square-terminal',
      'cursor',
      '2026.11.22-e9042b2',
      st('', 'Updating…'),
      { act: btn('Update', 's', '', 'off') },
    ),
    agent('code', 'codex', 'codex-cli 0.172.0', st('att', 'Not signed in'), {
      att: true,
      act: btn('Sign in', 's'),
    }),
    agent('code', 'codex', '', st('bad', 'Not installed'), {
      act: btn('Install', 's'),
    }),
    '<div class="s11-ag"><span class="s11-ai"><span class="s11-sk" style="width:14px;height:14px"></span></span><span class="s11-sk" style="width:64px;height:11px"></span><span class="s11-sk" style="width:110px;height:10px"></span><span class="r"><span class="s11-sk" style="width:52px;height:10px"></span></span></div>',
  ]),
  running: grp('Kept running', '', [
    row('Keep an idle agent running for', '', step('60') + unit('min')),
    row(
      'Agents kept running at once',
      'Up to ≈ 16 GB of this Mac’s 128 GB, at about 1.0 GB per agent.',
      step('16') + tag('Automatic'),
    ),
    row('Keep the Mac awake while agents work', '', sw(true)),
  ]),
  start: blk([
    row(
      'Getting started',
      'Revisit agent setup, profiles, and your first team.',
      btn('Open setup guide', 's'),
      { noq: true },
    ),
  ]),
});

const instructions = () => ({
  lead: lead('Words every agent reads before your first message.'),
  custom: grp('Custom instructions', '', [
    row(
      'Reply language',
      'Every agent answers you in this language, even when the task, files and tools around it are in English. Empty lets the agent choose.',
      inp('Russian', 150),
    ),
    '<div class="s11-r col"><div class="s11-rt"><div class="l"><span>For every agent</span>' +
      q() +
      '</div></div>' +
      ta(
        'Keep answers short and say what you verified.\nAsk before deleting anything or touching main.\nUse pnpm, never npm.',
        4,
      ) +
      '<div class="row" style="gap:12px"><span class="s11-foot grow">Handed to every agent at the start of each new chat or team run — one already running keeps what it started with.</span>' +
      btn('Remove from existing chats', 'g') +
      '</div></div>',
    '<div class="s11-r"><div class="s11-rt"><div class="l"><span>Geniro already tells every agent this first</span></div></div><div class="s11-rc">' +
      ic('chevron-right', 's fa') +
      '</div></div>',
  ]),
  cc: grp(
    'Command center',
    'Standing instructions for the command center manager. They apply from its next turn.',
    [
      '<div class="s11-r col">' +
        ta(
          'Ask me before starting more than three threads at once.\nPrefer the Dev team for anything that ends in a pull request.',
          3,
        ) +
        '</div>',
    ],
  ),
});

const updRow = (text, act) => row('Status', text, act);
const general = () => ({
  lead: lead('How the app looks and behaves. Changes are saved automatically.'),
  look: grp('Appearance', '', [
    row(
      'Theme',
      'System follows your macOS appearance and changes with it.',
      seg(['System', 'Light', 'Dark'], 'System'),
    ),
  ]),
  notif: grp('Notifications', '', [
    row(
      'Show system notifications',
      'Banners when an agent asks something and when a turn ends; clicking one opens that chat.',
      sw(true),
    ),
    row(
      'Warn about memory and disk use',
      'A strip at the top of the window and a notification when a chat’s processes use too much memory, or the Mac runs low.',
      sw(true),
    ),
    row(
      'Delivery',
      '',
      btn('macOS settings', 'g', 'external-link') + btn('Send a test', 's'),
    ),
  ]),
  transcript: grp('Transcript', '', [
    row(
      'Keep intermediate steps collapsed',
      'A turn’s tool calls start folded, file edits included.',
      sw(true),
    ),
    row(
      'Items loaded at a time',
      'How much of a long chat opens at once; a paired phone takes at most 250.',
      sel('1,000 items (default)'),
    ),
  ]),
  archive: grp('Archive', '', [
    row(
      'Archived chats',
      'Deleting is permanent. Counted from when you archived the chat.',
      sel('Keep for ever'),
    ),
  ]),
  updates: grp('Updates', '', [
    row(
      'Check for updates automatically',
      'Checks GitHub Releases on launch and every few minutes. Nothing is installed until you press Update now.',
      sw(true),
    ),
    updRow('Up to date (v1.350.1).', btn('Check now', 's')),
  ]),
  updStates: blk([
    updRow('Up to date (v1.350.1). Checked 4 min ago.', btn('Check now', 's')),
    updRow('Checking…', btn('Check now', 's', '', 'off')),
    updRow('Version 1.351.0 is available.', btn('Update now', 'p')),
    updRow(
      'Downloading 1.351.0 · 62%<span class="s11-pbi"><i style="width:62%"></i></span>',
      btn('Update now', 'p', '', 'off'),
    ),
    updRow(
      'Version 1.351.0 is installed. It starts after a restart.',
      btn('Restart now', 'p'),
    ),
    updRow(
      '<span class="s11-err">Could not check: no connection to GitHub Releases.</span>',
      btn('Check now', 's'),
    ),
  ]),
  diag: grp('Diagnostics', '', [
    row(
      'Attach a debugger to the daemon',
      'Inspector on 127.0.0.1:47619; add it in chrome://inspect → Configure. Restarts the daemon.',
      sw(false),
    ),
    row(
      'Debug log',
      'The daemon, agent and UI lines you can copy into a bug report.',
      '<span class="s11-kbd">⌥⌘L</span>',
      { noq: true },
    ),
  ]),
});

const faRow = (name, text, right) =>
  '<div class="s11-r"><div class="s11-rt"><div class="l"><span>' +
  name +
  '</span></div><div class="d tr" style="max-width:none">' +
  text +
  '</div></div><div class="s11-rc" style="min-width:124px;justify-content:flex-end">' +
  right +
  '</div></div>';
const faIcons = ib('pencil') + ib('trash-2');
const fast = () => ({
  lead: lead(
    'Your own buttons under the composer. Each one is a name and a piece of text; pressing it writes that text into the message box.',
  ),
  list: grp(
    'Your actions',
    '',
    [
      faRow(
        'Review the branch',
        'Review what changed on this branch and report findings.',
        faIcons,
      ),
      faRow(
        'Write tests',
        'Add unit tests for the change, run them and show the output.',
        faIcons,
      ),
      faRow(
        'Summarise',
        'Summarise what you did in five bullet points, risks first.',
        btn('Keep', 'g') + btn('Delete', 'd'),
      ),
    ],
    { n: '3 of 12', act: btn('New action', 's', 'plus') },
  ),
  editor:
    '<div class="blk" style="padding:14px;display:flex;flex-direction:column;gap:10px"><div><div class="fl">Name<span class="h">17 / 40</span></div><span class="s11-in foc" style="width:100%;height:32px;font-size:13px">Review the branch</span></div><div><div class="fl">What it says<span class="h">55 / 2,000</span></div>' +
    ta('Review what changed on this branch and report findings.', 3) +
    '</div><div class="row" style="justify-content:flex-end">' +
    btn('Cancel', 'g') +
    btn('Add action', 'p') +
    '</div></div>',
  editorErr:
    '<div class="blk" style="padding:14px;display:flex;flex-direction:column;gap:10px"><div><div class="fl">Name</div><span class="s11-in err ph" style="width:100%;height:32px;font-size:13px">Name</span><div class="s11-err" style="margin-top:5px">Give the action a name.</div></div><div class="row" style="justify-content:flex-end">' +
    btn('Cancel', 'g') +
    btn('Add action', 'p', '', 'off') +
    '</div></div>',
  empty:
    '<div class="blk">' +
    emp(
      'zap',
      'No fast actions yet',
      'Name one and write what it should say — its button appears under the composer.',
      '<div style="margin-top:8px">' +
        btn('New action', 'p', 'plus') +
        '</div>',
    ) +
    '</div>',
  composer:
    '<div class="blk" style="padding:12px 14px"><div class="fa" style="font-size:13px;min-height:40px">Ask anything…</div><div class="row" style="gap:6px;flex-wrap:wrap"><span class="pick q">Review the branch</span><span class="pick q">Write tests</span><span class="pick q">Summarise</span><span class="grow"></span>' +
    btn('Send', 'p', 'arrow-up') +
    '</div></div>',
});

const plug = (on, name, desc, meta, o) => {
  o = o || {};
  return (
    '<div class="s11-r' +
    (o.att ? ' s11-att' : '') +
    '">' +
    sw(on, o.dis) +
    '<div class="s11-rt"><div class="l"><span>' +
    name +
    '</span>' +
    (o.tag || '') +
    '</div><div class="d">' +
    desc +
    '</div><div class="s11-foot" style="margin-top:3px">' +
    meta +
    '</div></div><div class="s11-rc">' +
    (o.act || '') +
    ic('ellipsis', 's fa') +
    '</div></div>'
  );
};
const plugins = () => ({
  lead: lead(
    'Panels an agent builds for a chat’s right side. Each runs a command you approved and shows its result.',
  ),
  list: grp(
    'Plugins',
    '',
    [
      plug(
        true,
        'Last prod deploys',
        'Buttons: Refresh, Roll back',
        'Every folder · Last run 12 min ago',
      ),
      plug(
        true,
        'Open pull requests',
        'Buttons: Refresh',
        '2 folders · <span style="color:var(--bad)">Failed 5 min ago: gh exited with 1</span>',
      ),
      plug(false, 'Queue depth', 'Buttons: Refresh', '1 folder · Not run yet'),
      plug(
        false,
        'Flaky tests',
        'Buttons: Refresh, Open report',
        'Every folder · approve it in its chat’s Plugins block',
        { dis: true, tag: warn('Not approved') },
      ),
      plug(
        false,
        'Release notes',
        'Buttons: Refresh',
        'Every folder · approve the change in its chat’s Plugins block',
        { dis: true, tag: warn('Changed since approved') },
      ),
      plug(
        false,
        'old-panel',
        'The file could not be read as a plugin.',
        'plugins/old-panel.plugin.yaml',
        {
          dis: true,
          tag: '<span class="p8-tag" style="color:var(--bad)">Invalid file</span>',
        },
      ),
    ],
    { n: '6' },
  ),
  menu:
    '<div class="mn" style="width:230px"><div class="mn-i">' +
    ic('folder-open', 's') +
    'Show file in Finder</div><div class="mn-i">' +
    ic('play', 's') +
    'Run now in a folder…</div><div class="mn-i">' +
    ic('folders', 's') +
    'Edit folders</div><div class="mn-sep"></div><div class="mn-i dng">' +
    ic('trash-2', 's') +
    'Delete</div></div>',
  folders: dlg(
    420,
    'Folders for Open pull requests',
    '<div style="padding:12px 16px 14px;display:flex;flex-direction:column;gap:8px">' +
      find('Search folders') +
      '<div class="blk s11-b"><div class="s11-cf" style="padding:0 12px"><span class="s11-mono tr">~/code/acme-shop</span><span class="r">' +
      ib('x') +
      '</span></div><div class="s11-cf" style="padding:0 12px"><span class="s11-mono tr">~/code/acme-api</span><span class="r">' +
      ib('x') +
      '</span></div></div><span class="s11-lnk">' +
      ic('plus', 's') +
      'Choose a folder…</span></div>',
    '<span class="grow"></span>' + btn('Done', 'p'),
  ),
  empty:
    '<div class="blk">' +
    emp(
      'puzzle',
      'No plugins yet',
      'Ask an agent in a chat to make one — for example, “make a plugin that shows the last prod deploys”.',
    ) +
    '</div>',
});

const ent = (title, text, meta, right, cls) =>
  '<div class="s11-e ' +
  (cls || '') +
  '"><div class="bd"><div class="t">' +
  title +
  '</div><div class="x">' +
  text +
  '</div><div class="m">' +
  meta +
  '</div></div>' +
  (right ? '<div class="a">' + right + '</div>' : '') +
  '</div>';
const memTabs = (on) =>
  '<div class="row" style="gap:8px"><div class="grow">' +
  tabsP(on, [
    ['Entries', 42],
    ['Waiting for review', 3],
    ['Lessons'],
    ['Settings'],
  ]) +
  '</div></div>';
const memory = () => ({
  lead: lead(
    'The notes every agent shares, whatever its CLI — saved by agents as they work, or by you.',
  ),
  tabs: memTabs,
  bar:
    '<div class="s11-tb">' +
    find('Search memory') +
    btn('New entry', 'p', 'plus') +
    '</div>',
  filt:
    '<div class="s11-tb" style="flex-wrap:wrap">' +
    seg(
      ['In every chat 18', 'Search only 24', 'Forgotten 5'],
      'In every chat 18',
    ) +
    '<span class="grow"></span>' +
    sel('Any type') +
    sel('Every scope') +
    '</div>',
  entries: blk([
    ent(
      'Answer in short paragraphs',
      'Keep replies under five sentences unless asked for detail; lead with what changed.',
      tag('About you') +
        '<span>Global</span><span>written by you</span><span>read today</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Run the linter before pushing',
      'pnpm lint must pass before a push: CI runs lint without fixing, so a formatting slip fails the build.',
      tag('Feedback') +
        '<span>acme-shop</span><span>saved by claude</span><span>read 2 days ago</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Staging database is read-only',
      'Never run migrations against staging; ask in the data channel first.',
      tag('Project') +
        '<span>acme-api</span><span>saved by codex</span><span>read today</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Design tokens live in tokens.css',
      'Colours and spacing come from src/styles/tokens.css; never hard-code a hex in a component.',
      tag('Reference') +
        '<span>acme-shop</span><span>imported</span><span>never read</span>',
      ic('ellipsis', 's fa'),
    ),
  ]),
  sum: '<div class="s11-foot">18 of 42 titles in every new chat · 3 waiting for review · 5 forgotten</div>',
  waitSeg:
    '<div class="s11-tb">' +
    seg(['Entries 2', 'Lessons 1'], 'Entries 2') +
    '<span class="grow"></span>' +
    btn('Approve all', 'g') +
    '</div>',
  waiting: blk([
    ent(
      'Checkout totals are rounded per line',
      'Totals round each line before summing; a test that sums first is off by a cent.',
      tag('Project') +
        '<span>acme-shop</span><span>from “Fix checkout totals” · codex · 2 h ago</span>',
      btn('Approve', 's') + btn('Forget', 'g') + ib('pencil'),
    ),
    ent(
      'Prefer the staging preview for screenshots',
      'Local builds miss the CDN fonts, so a screenshot from localhost shows fallback type.',
      tag('Feedback') +
        '<span>Global</span><span>from “Landing polish” · claude · yesterday</span>',
      btn('Approve', 's') + btn('Forget', 'g') + ib('pencil'),
    ),
  ]),
  waitLessons: blk([
    ent(
      'Run the build before reporting a fix',
      'The turn said “fixed” after editing two files; the build was never run and failed on a type error.',
      tag('Lesson') +
        '<span>for the Dev team’s instructions</span><span>from “Flaky deploy” · $0.04</span>',
      btn('Approve', 's') + btn('Forget', 'g') + ib('pencil'),
    ),
  ]),
  waitEmpty:
    '<div class="blk">' +
    emp(
      'check',
      'Nothing is waiting',
      'New notes from agents show up here when Agent notes is set to Wait for my review.',
    ) +
    '</div>',
  lessons: grp(
    'Lessons',
    'When you archive a chat, a model reads it and notes up to three lessons from what went wrong.',
    [
      row(
        'Reflections',
        'Off: lessons are found only when you press Reflect now on a chat.',
        sel('Automatically when a thread is archived', 286),
      ),
      row(
        'Memory model',
        'The agent that reads chats for lessons.',
        sel('Same as the thread'),
      ),
      row(
        'Check found lessons with',
        'A second model checks each lesson before it is saved.',
        sel('claude · default model'),
      ),
      row(
        'Spend',
        'Today $0.42 · this month $6.10 · 4 chats read today · 3 lessons saved today',
        '',
        { noq: true },
      ),
    ],
  ),
  history: grp('History', '', [
    '<div class="s11-dev"><div class="grow" style="min-width:0"><div class="t">Flaky deploy</div><div class="d">2 lessons saved · 1 waiting for review</div></div><span class="s11-u">$0.11 · 2 h ago</span></div>',
    '<div class="s11-dev"><div class="grow" style="min-width:0"><div class="t">Fix checkout totals</div><div class="d">1 lesson saved</div></div><span class="s11-u">$0.06 · yesterday</span></div>',
    '<div class="s11-dev"><div class="grow" style="min-width:0"><div class="t">Landing polish</div><div class="d">Nothing to learn from</div></div><span class="s11-u">$0.03 · Nov 26</span></div>',
  ]),
  settings: grp('Memory settings', '', [
    row(
      'Shared memory',
      'Agents read and save notes in one memory, whatever their CLI. Off, agents get no memory tools.',
      sw(true),
    ),
    row(
      'Agent notes',
      'Wait for my review: no agent sees a new note until you approve it.',
      seg(['Saved at once', 'Wait for my review'], 'Wait for my review'),
    ),
    row(
      'Each CLI’s own memory off',
      'New chats use only this memory, not the notes each CLI keeps itself.',
      sw(true),
    ),
  ]),
  clean: grp('Clean up', '', [
    row(
      'Rarely used entries',
      '42 active · 31 read · 11 never read · 6 proposed now. Reads counted since Nov 1.',
      btn('Review…', 's'),
    ),
    row(
      'Forget cold entries automatically',
      'Moves them to Forgotten, with Undo. Never deletes, never asks a model.',
      sel('Off'),
    ),
    row(
      'Remove entries agents mark as not useful',
      'Forgotten when three more threads mark an entry not useful than helped; restorable for 30 days.',
      sw(true),
    ),
  ]),
  io: grp('Import, export and reset', '', [
    row(
      'Import',
      'Bring the notes each CLI kept in its own memory into this one. You pick which.',
      btn('Import…', 's'),
      { noq: true },
    ),
    row(
      'Export',
      'Every active and waiting entry as one Markdown file.',
      btn('Export…', 's'),
      { noq: true },
    ),
    row(
      'Forget all',
      'Hide every entry from every agent. Each stays restorable under Forgotten.',
      btn('Forget all', 'd'),
      { noq: true },
    ),
  ]),
});
module.exports = {
  q,
  lead,
  row,
  grp,
  blk,
  sw,
  sel,
  step,
  unit,
  seg,
  st,
  ta,
  inp,
  tag,
  warn,
  ib,
  find,
  emp,
  agent,
  cf,
  ent,
  agents,
  instructions,
  general,
  fast,
  plugins,
  memory,
};
