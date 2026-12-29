const L = require('./lib.cjs');
const A = require('./step11-a.cjs');
const { ic, btn, dlg } = L;
const {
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
} = A;
const pb = (p) =>
  '<span class="s11-pbi"><i style="width:' + p + '%"></i></span>';
const qr = (seed) => {
  let s = seed;
  const r = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const n = 25;
  let d = '';
  const fin = (x, y) =>
    (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (fin(x, y)) continue;
      if (r() > 0.52) d += 'M' + x + ' ' + y + 'h1v1h-1z';
    }
  const f = (x, y) =>
    'M' +
    x +
    ' ' +
    y +
    'h7v7h-7zM' +
    (x + 1) +
    ' ' +
    (y + 1) +
    'h5v5h-5zM' +
    (x + 2) +
    ' ' +
    (y + 2) +
    'h3v3h-3z';
  return (
    '<span class="s11-qr"><svg viewBox="0 0 25 25" shape-rendering="crispEdges" aria-hidden="true"><path fill-rule="evenodd" fill="#111" d="' +
    d +
    f(0, 0) +
    f(n - 7, 0) +
    f(0, n - 7) +
    '"/></svg></span>'
  );
};
const dev = (icon, name, sub, right, cls) =>
  '<div class="s11-dev ' +
  (cls || '') +
  '"><span class="s11-ai">' +
  ic(icon, 's') +
  '</span><div class="grow" style="min-width:0"><div class="t">' +
  name +
  '</div><div class="d">' +
  sub +
  '</div></div>' +
  (right || '') +
  '</div>';
const addr = (label, url, right) =>
  '<div class="s11-r"><div class="s11-rt"><div class="l"><span>' +
  label +
  '</span></div><div class="d s11-mono" style="color:var(--tx)">' +
  url +
  '</div></div><div class="s11-rc">' +
  (right || ib('copy')) +
  '</div></div>';
const side = (left, right) =>
  '<div style="display:flex;align-items:stretch"><div class="s11-b" style="flex:1;min-width:0">' +
  left +
  '</div><div style="padding:12px 14px;display:grid;place-items:center;border-left:1px solid var(--line)">' +
  right +
  '</div></div>';
const dots = ic('ellipsis', 's fa');

const knowledge = () => ({
  lead: lead(
    'The documents agents read and save, whatever their CLI. How they may save is set below.',
  ),
  main: grp('Agent knowledge', '', [
    row(
      'Agent knowledge',
      'Agents find and read documents, whatever their CLI. Off, they get no knowledge tools and no index — the documents stay here to edit.',
      sw(true),
    ),
    row(
      'Agent writes',
      'Wait for my review: a new document or change waits for you first.',
      seg(['Saved at once', 'Wait for my review'], 'Saved at once'),
    ),
  ]),
  link: blk([
    row(
      'Documents',
      '14 documents · 2 waiting for review',
      btn('Open Knowledge', 'g', 'arrow-up-right'),
      { noq: true },
    ),
  ]),
});

const search = () => ({
  lead: lead(
    'How agents find notes, knowledge documents and chats — by their words and by what they mean.',
  ),
  main: grp('Search by meaning', '', [
    row(
      'Search by meaning',
      'Also find notes, documents and chats by what they mean, not only by their words.',
      sw(true),
    ),
    row(
      'Memory notes',
      'Find notes that mean the same thing, not only the same words.',
      sw(true),
    ),
    row(
      'Knowledge documents',
      'Find documents that mean the same thing, not only the same words.',
      sw(true),
    ),
    row(
      'Chat messages',
      'Indexing chats takes the most CPU and disk.',
      sw(true),
    ),
    row(
      'Index chats from',
      'Older chats leave the meaning index; word search still finds them.',
      sel('Last 90 days'),
    ),
  ]),
  model: grp('Model and index', '', [
    row(
      'EmbeddingGemma 2',
      'Ready · 346 MB model · 212 MB index · kept on this Mac',
      btn('Delete…', 'd'),
      { noq: true },
    ),
  ]),
  states: blk([
    row(
      'Search by meaning',
      'A one-time download of the 346 MB search model from Geniro’s releases. It runs on this Mac.',
      sw(false),
    ),
    row(
      'Downloading the search model',
      '142 of 346 MB' + pb(41),
      btn('Stop', 'g'),
      { noq: true },
    ),
    row(
      'Checking the download',
      'The files are checked against their checksums before the model is used.',
      '',
      { noq: true },
    ),
    row(
      'Indexing chats',
      '1,240 of 3,870 · search already finds what is indexed' + pb(32),
      '',
      { noq: true },
    ),
    row(
      'The download did not finish',
      'Search keeps matching words.',
      btn('Resume', 's'),
      { noq: true, cls: 's11-att' },
    ),
    row(
      'A newer search model is available',
      'Search keeps using the current one meanwhile.',
      btn('Download', 's'),
      { noq: true },
    ),
    row(
      'Search by meaning',
      'Needs macOS 14 or later. This Mac runs macOS 13.6 — search keeps matching words.',
      sw(false, true),
    ),
  ]),
  custom: blk([
    row(
      'Index chats from',
      'Pick a period, or Custom for any number of whole days.',
      sel('Custom') + inp('45', 52) + unit('days'),
    ),
  ]),
  phone: blk([
    row(
      'Search by meaning',
      'Turned on or off on the Mac that runs Geniro.',
      st('ok', 'On'),
      { noq: true },
    ),
  ]),
});

const remote = () => ({
  lead: lead(
    'Serve this app to your Wi-Fi so a phone can open the same live chats — a device pairs with a code shown here.',
  ),
  off: blk([
    row(
      'Remote access',
      'Serves this app to your Wi-Fi so a phone can open the same live chats. Off, the port is never opened at all.',
      sw(false),
    ),
  ]),
  on: blk([
    row(
      'Remote access',
      'Serves this app to your Wi-Fi so a phone can open the same live chats.',
      sw(true),
    ),
  ]),
  open: grp('Open on a device', 'The addresses to type or scan on the phone.', [
    side(
      addr('This device (.local)', 'http://studio.local:47700') +
        addr(
          'This device (IP address, if .local doesn’t resolve)',
          'http://192.168.1.24:47700',
        ),
      qr(7),
    ),
  ]),
  code: grp('Pairing code', '', [
    row(
      '<span class="s11-code">482 913</span>',
      'A new device types this.',
      btn('New code', 's', 'refresh-cw'),
      { noq: true },
    ),
  ]),
  devices: grp(
    'Paired devices',
    'A paired device can open your chats, so revoke any you no longer use or recognise.',
    [
      dev('smartphone', 'iPhone · Safari', 'Paired Nov 21', btn('Revoke', 'g')),
      dev('tablet', 'iPad · Chrome', 'Paired Nov 3', btn('Revoke', 'g')),
    ],
    { n: '2' },
  ),
  noDevices: grp('Paired devices', '', [
    '<div class="s11-r"><div class="s11-rt"><div class="d">No device has paired yet.</div></div></div>',
  ]),
  pub: grp('Public address', '', [
    row(
      'Internet address',
      'Reach this Mac from outside your Wi-Fi: start a tunnel and get a public link.',
      btn('Get an address', 's'),
    ),
  ]),
  pubOn: grp('Public address', '', [
    side(
      addr(
        'Public (via cloudflared)',
        'https://calm-otter-42.trycloudflare.com',
        ib('copy') + btn('Close address', 'g'),
      ) +
        '<div class="s11-r"><div class="s11-rt"><div class="d">Scan to open the public link on your phone. Closing the address shuts the tunnel down; the link stops working.</div></div></div>',
      qr(19),
    ),
  ]),
  pubBusy: blk([
    row('Internet address', 'Starting a tunnel…', btn('Cancel', 'g'), {
      noq: true,
    }),
  ]),
  phone: blk([
    row(
      'Pairing code',
      'Shown on your computer. Open Settings → Remote access on the computer running Geniro. A paired device is never sent the code.',
      '',
      { noq: true },
    ),
  ]),
});

const sharing = () => ({
  lead: lead(
    'Share a page as an encrypted link anyone holding it can open — uploaded through your own gcloud, aws or command, never a Geniro server.',
  ),
  agents: grp('Agents', '', [
    row(
      'Let agents share pages',
      'An agent asked to share a page uploads it to the default place below and gets its link.',
      sw(true),
    ),
  ]),
  places: grp(
    'Places to share to',
    '',
    [
      row(
        'Default place to share to',
        'Where a Share press and an agent upload.',
        sel('Company artifacts'),
      ),
      dev(
        'cloud',
        'Company artifacts',
        'Google Cloud Storage (gcloud) · share.acme.test',
        st('ok', 'Signed in') + btn('Check', 'g') + dots,
      ),
      dev(
        'cloud',
        'Team bucket',
        'Amazon S3 (aws) · pages.acme.test',
        st('att', 'Sign-in required') + btn('Sign in to Amazon S3', 's') + dots,
        's11-att',
      ),
      dev(
        'terminal',
        'Scripted upload',
        'Your own command',
        st('', 'Not checked') + btn('Check', 'g') + dots,
      ),
    ],
    { act: btn('Add a place', 's', 'plus') },
  ),
  placesEmpty: grp('Places to share to', '', [
    row(
      'Default place to share to',
      'Where a Share press and an agent upload.',
      '<span class="s11-u">Nowhere yet</span>',
    ),
    '<div class="s11-r"><div class="s11-rt"><div class="d">Set up a storage place to upload shared pages to.</div></div><div class="s11-rc">' +
      btn('Add a place', 'p', 'plus') +
      '</div></div>',
  ]),
  expiry: grp('Expiry', '', [
    row(
      'Revoke shared pages',
      'Counted from when a page was first shared. Its link stops working; checked every few hours while Geniro runs.',
      sel('After 30 days'),
    ),
  ]),
  shared: grp(
    'Shared pages',
    '',
    [
      dev(
        'file-text',
        'Q4 pricing comparison',
        'Company artifacts · shared Nov 27',
        btn('Copy link', 'g', 'link') + btn('Revoke', 'g'),
      ),
      dev(
        'file-text',
        'Onboarding walkthrough',
        'Company artifacts · shared Nov 22',
        btn('Copy link', 'g', 'link') + btn('Revoke', 'g'),
      ),
      dev(
        'file-text',
        'Incident timeline',
        'Team bucket · shared Nov 12',
        btn('Copy link', 'g', 'link') + btn('Revoke', 'g'),
      ),
    ],
    { n: '3', act: btn('Revoke all', 'd') },
  ),
  sharedEmpty: grp('Shared pages', '', [
    '<div class="s11-r"><div class="s11-rt"><div class="d">Nothing is shared right now.</div></div></div>',
  ]),
  addDlg: dlg(
    460,
    'Add a place',
    '<div style="padding:12px 16px 14px;display:flex;flex-direction:column;gap:12px"><div><div class="fl">Kind of place</div>' +
      seg(
        ['Google Cloud Storage', 'Amazon S3', 'Your own command'],
        'Google Cloud Storage',
      ) +
      '</div><div><div class="fl">Name</div><span class="s11-in" style="width:100%;height:32px;font-size:13px">Company artifacts</span><div class="s11-foot" style="margin-top:5px">Only for you: how this place is listed here and in the Share to picker.</div></div><div><div class="fl">Bucket</div><span class="s11-in mono" style="width:100%;height:32px">acme-shared-pages</span></div><div><div class="fl">Link address</div><span class="s11-in mono foc" style="width:100%;height:32px">https://share.acme.test</span><div class="s11-foot" style="margin-top:5px">Use a domain of your own. A shared one (storage.googleapis.com, s3.amazonaws.com) lets any other page on it read the key from a link.</div></div></div>',
    '<span class="grow"></span>' + btn('Cancel', 'g') + btn('Add place', 'p'),
  ),
  revokeDlg: dlg(
    400,
    'Revoke this link?',
    '<div style="padding:12px 16px 14px;font-size:13px;line-height:1.5;color:var(--tx2)">The shared page is deleted where it was uploaded, and the link stops opening for everyone who has it. This cannot be undone.</div>',
    '<span class="grow"></span>' + btn('Cancel', 'g') + btn('Revoke', 'd'),
  ),
});

const thr = (title, sig, p) =>
  '<div class="s11-dev"><div class="grow" style="min-width:0"><div class="t">' +
  title +
  '</div><div class="d">' +
  sig +
  '</div></div><div class="s11-bar" style="width:72px;flex:none"><i style="width:' +
  p +
  '%"></i></div></div>';
const sysan = () => ({
  lead: lead(
    'An agent reads the troubled threads of a period — flags agents raised, failed tools, unmet goals — and proposes what to fix in Geniro, your agent instructions and memory.',
  ),
  run: grp('Run an analysis', '', [
    row(
      'Period',
      'The threads whose last activity falls in this period are read.',
      sel('Last 7 days'),
    ),
    row(
      'Threads',
      '14 threads with signals · 9 flags · 23 failed tool calls · 2 system threads',
      btn('Show threads', 'g'),
    ),
    row(
      'Agent',
      'The CLI that reads the threads and writes the report.',
      sel('claude') + sel('default model'),
    ),
    row(
      'List price',
      '$3.00 in · $15.00 out per million tokens, from the published price list.',
      '',
      { noq: true },
    ),
    '<div class="s11-r"><span class="s11-foot grow">Writes one report.</span>' +
      btn('Start analysis', 'p') +
      '</div>',
  ]),
  none: blk([
    row('Threads', 'No thread in this period has anything to analyse.', '', {
      noq: true,
    }),
    '<div class="s11-r"><span class="s11-foot grow">Start needs at least one thread with a signal.</span>' +
      btn('Start analysis', 'p', '', 'off') +
      '</div>',
  ]),
  working: blk([
    '<div class="s11-dev"><span class="s11-ai">' +
      ic('loader-circle', 's') +
      '</span><div class="grow" style="min-width:0"><div class="t">An analysis of the last 7 days is working.</div><div class="d">Started 3 min ago · claude</div></div>' +
      btn('Open', 's') +
      '</div>',
  ]),
  past: grp(
    'Past analyses',
    '',
    [
      dev(
        'scan-search',
        'Last 7 days · Nov 22',
        '11 threads · claude · $1.84',
        warn('Waiting for you'),
      ),
      dev(
        'scan-search',
        'Last 30 days · Nov 1',
        '46 threads · claude · $6.20',
        st('', 'Report kept'),
      ),
      dev(
        'scan-search',
        'Last 7 days · Oct 25',
        '8 threads · codex · cost not measured for this model',
        st('', 'Report kept'),
      ),
    ],
    { n: '3' },
  ),
  pastEmpty: grp('Past analyses', '', [
    '<div class="s11-r"><div class="s11-rt"><div class="d">No analysis yet.</div></div></div>',
  ]),
  threads: dlg(
    500,
    'Threads in this period',
    '<div style="padding:12px 16px 14px;display:flex;flex-direction:column;gap:8px"><div class="row">' +
      sel('All kinds') +
      '<span class="grow"></span><span class="s11-u">14 threads</span></div><div class="blk s11-b">' +
      thr('Flaky deploy', '3 flags · 5 failed tool calls · goal not met', 92) +
      thr('Fix checkout totals', '2 flags · 2 failed tool calls', 61) +
      thr('Landing polish', '1 flag', 34) +
      thr(
        'Thread analysis · Flaky deploy',
        'System thread · 1 proposal not applied',
        22,
      ) +
      '</div></div>',
    '<span class="grow"></span>' + btn('Done', 'p'),
    'Last 7 days',
  ),
});

const srow = (name, desc, pct, size, act) =>
  '<div class="s11-sr"><div style="min-width:0"><div class="t">' +
  name +
  '</div><div class="d">' +
  desc +
  '</div></div><div class="s11-bar"><i style="width:' +
  pct +
  '%"></i></div><div class="sz">' +
  size +
  '</div><div class="ac">' +
  (act || '') +
  '</div></div>';
const skrow = () =>
  '<div class="s11-sr"><div><span class="s11-sk" style="width:120px;height:11px"></span><span class="s11-sk" style="width:210px;height:9px;margin-top:7px"></span></div><span class="s11-sk" style="height:6px"></span><span class="s11-sk" style="height:10px;width:44px;margin-left:auto"></span><span></span></div>';
const storage = () => ({
  lead: lead(
    'What Geniro keeps on this Mac and how much room each part takes. Every delete asks first.',
  ),
  total:
    '<div class="row" style="gap:12px"><div class="s11-fig"><span class="v">2.3 GB</span><span class="s">in use · measured just now</span></div><span class="grow"></span>' +
    btn('Measure again', 'g', 'refresh-cw') +
    '</div>',
  chats: grp(
    'Chats',
    '',
    [
      srow(
        'Agent conversations',
        'Conversation stores your chats resume from.',
        100,
        '1.1 GB',
        '',
      ),
      srow(
        'Database',
        'Runs, messages and history.',
        37,
        '412 MB',
        btn('Compact…', 'g'),
      ),
      srow(
        'Chat files',
        'Pictures, pages and uploads that chats hold.',
        29,
        '318 MB',
        '',
      ),
      srow(
        'Search index',
        'Rebuilt when deleted. Delete it in Settings → Search.',
        19,
        '212 MB',
        '',
      ),
      srow(
        'Archived chats',
        '38 chats in the archive.',
        9,
        '96 MB',
        btn('Delete…', 'g'),
      ),
      srow('Task files', 'Pictures attached to board cards.', 1, '12 MB', ''),
    ],
    { n: '2.1 GB' },
  ),
  app: grp(
    'Teams and app',
    '',
    [
      srow(
        'Window cache',
        'Rebuilt as you use the app.',
        13,
        '141 MB',
        btn('Clear cache', 'g'),
      ),
      srow(
        'Logs',
        'The debug log, rotated as it grows.',
        3,
        '38 MB',
        btn('Delete old…', 'g'),
      ),
      srow(
        'Team backups',
        'Copies saved before a team was replaced or restored.',
        1,
        '9.0 MB',
        btn('Delete…', 'g'),
      ),
      srow(
        'Agent caches',
        'Probes and listings rebuilt whenever they are missing.',
        0,
        '2.1 MB',
        '',
      ),
      srow('Plugins', 'Managed in Settings → Plugins.', 0, '1.2 MB', ''),
      srow('App state', 'Files Geniro needs to run. Kept.', 0, '68 KB', ''),
      srow('Teams', 'Your team library.', 0, '4.0 KB', ''),
    ],
    { n: '191 MB' },
  ),
  measuring: blk([skrow(), skrow(), skrow()]),
  compact: dlg(
    420,
    'Compact the database?',
    '<div style="padding:12px 16px 14px;font-size:13px;line-height:1.5;color:var(--tx2)">Geniro’s background service restarts and compacts the database before it serves anything again. Chats are not changed.</div>',
    '<span class="grow"></span>' +
      btn('Cancel', 'g') +
      btn('Restart &amp; compact', 'p'),
  ),
  delArch: dlg(
    420,
    'Delete all 38 chats in the archive?',
    '<div style="padding:12px 16px 14px;display:flex;flex-direction:column;gap:10px"><div class="row">' +
      seg(
        ['All archived', 'Older than 30 days', 'Older than 90 days'],
        'All archived',
      ) +
      '</div><div style="font-size:13px;line-height:1.5;color:var(--tx2)">Every archived chat and everything it holds are deleted for good. Chats that are not archived stay. This cannot be undone.</div></div>',
    '<span class="grow"></span>' +
      btn('Cancel', 'g') +
      btn('Delete 38 chats · 96 MB', 'd'),
  ),
});

const KI = {
  New: 'sparkles',
  Improved: 'trending-up',
  Fixed: 'bug',
  Internal: 'wrench',
};
const ver = (v, date, groups, tg) =>
  '<div class="s11-v"><div class="s11-vh"><b>' +
  v +
  '</b>' +
  (tg ? '<span class="tg">' + tg + '</span>' : '') +
  '<span class="dt">' +
  date +
  '</span></div>' +
  groups
    .map(
      (g) =>
        '<div class="s11-kd">' +
        ic(KI[g[0]], 'xs') +
        g[0] +
        '</div><ul>' +
        g[1].map((t) => '<li>' + t + '</li>').join('') +
        '</ul>',
    )
    .join('') +
  '</div>';
const V = [
  ver(
    '1.350.1',
    'Nov 29, 2026',
    [
      [
        'Fixed',
        [
          'A question card shows a picture or text the agent attached to every answer once, instead of under each answer.',
        ],
      ],
    ],
    'this app',
  ),
  ver('1.350.0', 'Nov 28, 2026', [
    [
      'Improved',
      [
        '<b>System chats:</b> thread, team and system analyses, team builder chats and project chats now open as ordinary chats in a System section at the bottom of the chat list, instead of popups and docked panels.',
      ],
    ],
  ]),
  ver('1.349.4', 'Nov 28, 2026', [
    [
      'Fixed',
      [
        'A team’s header timer keeps counting while a member works inside a call it is still answering.',
        'The “Where the run went” member costs now add up to the run’s total.',
      ],
    ],
  ]),
  ver('1.349.0', 'Nov 26, 2026', [
    [
      'New',
      [
        '<b>Plugins:</b> blocks in a chat’s right panel that run a command you approved and show what it prints.',
      ],
    ],
    [
      'Internal',
      ['Agents load a much shorter project guide in every session.'],
    ],
  ]),
];
const changelog = () => ({
  lead: lead(
    'What changed in every Geniro version, newest first. After an update Geniro opens the part you have not seen yet.',
  ),
  bar:
    '<div class="s11-tb">' +
    find('Search changes or a version') +
    sel('All changes') +
    sel('Jump to version') +
    '</div>',
  barPhone:
    '<div class="s11-tb">' + find('Search changes') + sel('All') + '</div>',
  meta: '<div class="s11-foot">718 versions · this app is 1.350.1</div>',
  list:
    '<div>' +
    V[0] +
    V[1] +
    '<div class="s11-seen">You have seen everything below</div>' +
    V[2] +
    V[3] +
    '</div>',
  short:
    '<div>' +
    V[0] +
    V[1] +
    '<div class="s11-seen">You have seen everything below</div>' +
    V[2] +
    '</div>',
  kinds:
    '<div class="mn" style="width:190px"><div class="mn-i on">All changes<span class="r">' +
    ic('check', 's') +
    '</span></div><div class="mn-i">' +
    ic('sparkles', 's') +
    'New</div><div class="mn-i">' +
    ic('trending-up', 's') +
    'Improved</div><div class="mn-i">' +
    ic('bug', 's') +
    'Fixed</div><div class="mn-i">' +
    ic('wrench', 's') +
    'Internal</div></div>',
  none:
    '<div class="blk">' +
    emp(
      'search',
      'No changes match.',
      'Try another word, or pick All changes.',
    ) +
    '</div>',
});

const NAV = [
  [
    'Agents',
    [
      ['bot', 'Agents'],
      ['scroll-text', 'Instructions'],
      ['zap', 'Fast actions'],
      ['puzzle', 'Plugins'],
    ],
  ],
  [
    'What agents know',
    [
      ['brain', 'Memory', 3],
      ['book-open', 'Knowledge'],
      ['search', 'Search'],
    ],
  ],
  [
    'Access',
    [
      ['smartphone', 'Remote access'],
      ['share-2', 'Sharing'],
    ],
  ],
  [
    'App',
    [
      ['sliders-horizontal', 'General'],
      ['scan-search', 'System analysis'],
      ['hard-drive', 'Storage'],
      ['sparkles', 'What’s new'],
    ],
  ],
];
const FLAT = [
  ['sliders-horizontal', 'General'],
  ['zap', 'Fast actions'],
  ['smartphone', 'Remote access'],
  ['share-2', 'Sharing'],
  ['brain', 'Memory', 3],
  ['book-open', 'Knowledge'],
  ['puzzle', 'Plugins'],
  ['search', 'Search'],
  ['scan-search', 'System analysis'],
  ['hard-drive', 'Storage'],
  ['sparkles', 'What’s new'],
];
const ni = (on) => (it) =>
  '<div class="s11-ni ' +
  (it[1] === on ? 'on' : '') +
  '">' +
  ic(it[0], 's') +
  '<span class="tr">' +
  it[1] +
  '</span>' +
  (it[2] ? '<span class="s11-cnt">' + it[2] + '</span>' : '') +
  '</div>';
const nav = (on, o) => {
  o = o || {};
  return (
    '<div class="s11-nav" style="' +
    (o.w ? 'width:' + o.w + 'px;' : '') +
    (o.solo ? 'border-radius:10px;border-right:0;padding-bottom:10px' : '') +
    '"><div class="s11-nh">Settings</div>' +
    (o.search === false ? '' : find('Search settings')) +
    (o.flat
      ? '<div style="height:4px"></div>' + FLAT.map(ni(on)).join('')
      : NAV.map(
          (g) =>
            '<div class="s11-ng">' +
            g[0] +
            '</div>' +
            g[1].map(ni(on)).join(''),
        ).join('')) +
    '</div>'
  );
};
const navFound = () =>
  '<div class="s11-nav" style="border-radius:10px;border-right:0;padding-bottom:10px;width:300px"><div class="s11-nh">Settings</div><div class="find" style="color:var(--tx);box-shadow:inset 0 0 0 1.5px var(--tx3)">' +
  ic('search', 's') +
  '<span class="tr">review</span><span class="grow"></span>' +
  ic('x', 'xs') +
  '</div><div class="s11-ng">3 settings</div><div class="s11-ni hit" style="height:44px;align-items:center"><div style="min-width:0"><div class="tr" style="color:var(--tx)">Agent notes</div><div class="tr" style="font-size:11.5px;color:var(--tx3)">Memory › Settings</div></div></div><div class="s11-ni" style="height:44px"><div style="min-width:0"><div class="tr" style="color:var(--tx)">Agent writes</div><div class="tr" style="font-size:11.5px;color:var(--tx3)">Knowledge</div></div></div><div class="s11-ni" style="height:44px"><div style="min-width:0"><div class="tr" style="color:var(--tx)">Waiting for review</div><div class="tr" style="font-size:11.5px;color:var(--tx3)">Memory</div></div><span class="s11-cnt">3</span></div></div>';
const pList = () =>
  NAV.map(
    (g) =>
      '<div><div class="s11-pg">' +
      g[0] +
      '</div><div class="blk s11-b">' +
      g[1]
        .map(
          (it) =>
            '<div class="s11-pi">' +
            ic(it[0], 's') +
            '<span class="tr">' +
            it[1] +
            '</span><span class="v">' +
            (it[2]
              ? '<span class="s11-cnt" style="margin:0">' + it[2] + '</span>'
              : it[1] === 'Agents'
                ? '3 ready'
                : it[1] === 'Remote access'
                  ? 'On'
                  : it[1] === 'Storage'
                    ? '2.3 GB'
                    : '') +
            ic('chevron-right', 's') +
            '</span></div>',
        )
        .join('') +
      '</div></div>',
  ).join('');
module.exports = {
  pb,
  qr,
  dev,
  addr,
  knowledge,
  search,
  remote,
  sharing,
  sysan,
  storage,
  changelog,
  nav,
  navFound,
  pList,
  NAV,
  FLAT,
};
