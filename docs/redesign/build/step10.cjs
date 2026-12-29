const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const {
  M,
  ic,
  btn,
  av,
  avs,
  figc,
  optc,
  wrapper,
  desk,
  tablet,
  phone,
  phoneTabs,
  pBack,
  dlg,
  pageHead,
  pageFoot,
  themeBar,
} = L;
let CUR = path.join(__dirname, '..', 'shots', 'current-step-10');
const css10 = fs.readFileSync(path.join(__dirname, 'step10.css'), 'utf8');
const pcA = '#7ba4d8',
  pcD = '#b294d3';
// deterministic synthetic series
const rnd = (seed) => {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
};
const series = (n, seed, lo, hi, wk) => {
  const r = rnd(seed);
  return Array.from({ length: n }, (_, i) => {
    const weekend = i % 7 === 5 || i % 7 === 6;
    const v = lo + r() * (hi - lo);
    return Math.round((weekend && wk ? v * 0.25 : v) * 100) / 100;
  });
};
const SPEND = series(30, 7, 4, 26, true);
const THREADS = series(30, 11, 1, 9, true).map(Math.round);
const TIN = series(30, 5, 20, 90, true),
  TOUT = series(30, 9, 4, 22, true);
const ADD = series(30, 21, 40, 620, true),
  REM = series(30, 23, 10, 300, true);
const day = (i) => {
  const d = i + 1;
  return d === 1 ? 'Oct 31' : 'Nov ' + (d - 1);
};
const spark = (vals, w, h) => {
  const mx = Math.max.apply(null, vals),
    mn = Math.min.apply(null, vals);
  const pts = vals.map((v, i) => [
    Math.round((i / (vals.length - 1)) * (w - 6) * 10) / 10 + 3,
    Math.round((h - 4 - ((v - mn) / (mx - mn || 1)) * (h - 8)) * 10) / 10 + 0,
  ]);
  const last = pts[pts.length - 1];
  return (
    '<svg width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" aria-hidden="true"><polyline fill="none" stroke="var(--tx3)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" points="' +
    pts.map((p) => p.join(',')).join(' ') +
    '"/><circle cx="' +
    last[0] +
    '" cy="' +
    last[1] +
    '" r="2.5" fill="var(--tx)"/></svg>'
  );
};
const tile = (label, value, sub, vals, o = {}) =>
  '<div class="s10-t ' +
  (o.on ? 'on' : '') +
  '"><div class="l">' +
  label +
  '</div><div class="v">' +
  value +
  '</div>' +
  (o.note
    ? '<div class="nm">' + o.note + '</div>'
    : '<div class="s">' + (sub || '&nbsp;') + '</div>') +
  (vals ? spark(vals, 56, 20) : '') +
  '</div>';
const kpis = (on) =>
  '<div class="s10-k">' +
  tile('Spent', '$412.60', '$13.75 a day', SPEND, { on: on === 'spend' }) +
  tile('Agent time', '61h 20m', '34m a thread', series(30, 3, 20, 190, true), {
    on: on === 'time',
  }) +
  tile('Threads', '108', '3.6 a day', THREADS, { on: on === 'threads' }) +
  tile(
    'Pull requests',
    '47',
    '31 merged',
    series(30, 13, 0, 4, true).map(Math.round),
    { on: on === 'prs' },
  ) +
  '</div>';
const sub = () =>
  '<div class="s10-sub"><span><b>$0.33</b> a turn</span><span><b>1,240</b> turns</span><span>Lines <b>+18.4k</b> <b>−6.1k</b></span><span><b>34m</b> average thread, over 96 threads</span></div>';
const yAxis = (ticks) =>
  '<div class="s10-y">' +
  ticks.map((t) => '<span>' + t + '</span>').join('') +
  '</div>';
const grid = (n) =>
  Array.from(
    { length: n },
    (_, i) =>
      '<i class="gl" style="bottom:' + ((i + 1) / (n + 1)) * 100 + '%"></i>',
  ).join('') + '<i class="gl" style="top:0"></i>';
const xAxis = () =>
  '<div class="s10-x"><span>Oct 31</span><span>Nov 7</span><span>Nov 14</span><span>Nov 21</span><span>Nov 29</span></div>';
const colsSpend = (show) =>
  '<div class="s10-cols">' +
  SPEND.map(
    (v, i) =>
      '<div class="s10-c ' +
      (i === show ? 'show' : '') +
      '" style="--h:' +
      Math.round((v / 30) * 100) +
      '%"><b></b><span class="s10-tip"><b>' +
      day(i) +
      '</b>$' +
      v.toFixed(2) +
      ' · ' +
      THREADS[i] +
      ' threads</span></div>',
  ).join('') +
  '</div>';
const colsThreads = () =>
  '<div class="s10-cols">' +
  THREADS.map(
    (v, i) =>
      '<div class="s10-c" style="--h:' +
      Math.round((v / 10) * 100) +
      '%"><b></b><span class="s10-tip"><b>' +
      day(i) +
      '</b>' +
      v +
      ' threads</span></div>',
  ).join('') +
  '</div>';
const colsTokens = (show) =>
  '<div class="s10-cols">' +
  TIN.map(
    (v, i) =>
      '<div class="s10-c ' +
      (i === show ? 'show' : '') +
      '" style="--h:' +
      Math.round(((v + TOUT[i]) / 120) * 100) +
      '%"><b class="out" style="height:' +
      Math.round((TOUT[i] / 120) * 100) +
      '%;border-radius:4px 4px 0 0"></b><b class="in" style="height:' +
      Math.round((v / 120) * 100) +
      '%"></b><span class="s10-tip"><b>' +
      day(i) +
      '</b>In ' +
      Math.round(v) +
      'k · Out ' +
      Math.round(TOUT[i]) +
      'k</span></div>',
  ).join('') +
  '</div>';
const mirror = () =>
  '<div class="s10-mir">' +
  ADD.map(
    (v, i) =>
      '<div class="m"><div><i style="--a:' +
      Math.round((v / 700) * 100) +
      '%"></i></div><div><u style="--r:' +
      Math.round((REM[i] / 700) * 100) +
      '%"></u></div></div>',
  ).join('') +
  '</div>';
const cumul = () => {
  let t = 0;
  const pts = SPEND.map((v, i) => {
    t += v;
    return [i, t];
  });
  const mx = 450,
    w = 1000,
    h = 180;
  const P = pts.map(([i, v]) => [
    Math.round((i / 29) * w),
    Math.round(h - (v / mx) * h),
  ]);
  const line = P.map((p) => p.join(',')).join(' ');
  const last = P[P.length - 1];
  return (
    '<svg viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible" aria-hidden="true"><polygon points="0,' +
    h +
    ' ' +
    line +
    ' ' +
    w +
    ',' +
    h +
    '" fill="var(--tx)" opacity=".08"/><polyline points="' +
    line +
    '" fill="none" stroke="var(--tx)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg><span style="position:absolute;right:-4px;top:' +
    (last[1] / h) * 100 +
    '%;width:8px;height:8px;border-radius:50%;background:var(--tx);box-shadow:0 0 0 2px var(--bg3);transform:translateY(-50%)"></span><span style="position:absolute;right:10px;top:calc(' +
    (last[1] / h) * 100 +
    '% - 22px);font-size:12px;font-weight:500;font-variant-numeric:tabular-nums">$412.60</span>'
  );
};
const seg = (list, on, cls) =>
  '<span class="seg3 ' +
  (cls || '') +
  '">' +
  list
    .map((t) => '<span class="' + (t === on ? 'on' : '') + '">' + t + '</span>')
    .join('') +
  '</span>';
const chartHead = (title, note, right) =>
  '<div class="s10-ch"><b>' +
  title +
  '</b><span class="n">' +
  (note || '') +
  '</span><span class="grow"></span>' +
  (right || '') +
  '</div>';
const chartSpend = (o = {}) =>
  '<div class="s10-card" style="--ph:' +
  (o.ph || 190) +
  'px">' +
  chartHead(
    'Spend',
    'per day · Oct 31 – Nov 29',
    seg(['Per day', 'Running total'], 'Per day') +
      '<span class="a-ib" title="Show as a table">' +
      ic('table-2') +
      '</span>',
  ) +
  '<div class="s10-plot">' +
  yAxis(['$30', '$20', '$10', '$0']) +
  '<div class="s10-p">' +
  grid(2) +
  colsSpend(o.show === undefined ? 17 : o.show) +
  '</div>' +
  xAxis() +
  '</div></div>';
const chartTotal = (o = {}) =>
  '<div class="s10-card" style="--ph:' +
  (o.ph || 190) +
  'px">' +
  chartHead(
    'Spend',
    'running total · Oct 31 – Nov 29',
    seg(['Per day', 'Running total'], 'Running total') +
      '<span class="a-ib">' +
      ic('table-2') +
      '</span>',
  ) +
  '<div class="s10-plot">' +
  yAxis(['$450', '$300', '$150', '$0']) +
  '<div class="s10-p">' +
  grid(2) +
  cumul() +
  '</div>' +
  xAxis() +
  '</div></div>';
const legendTok =
  '<span class="s10-lg"><span><i style="background:var(--c-in)"></i>In</span><span><i style="background:var(--c-out)"></i>Out</span></span>';
const chartTokens = (o = {}) =>
  '<div class="s10-card" style="--ph:' +
  (o.ph || 190) +
  'px">' +
  chartHead(
    'Tokens',
    'in and out, per day',
    legendTok + '<span class="a-ib">' + ic('table-2') + '</span>',
  ) +
  '<div class="s10-plot">' +
  yAxis(['120k', '80k', '40k', '0']) +
  '<div class="s10-p">' +
  grid(2) +
  colsTokens(o.show) +
  '</div>' +
  xAxis() +
  '</div></div>';
const chartLines = (o = {}) =>
  '<div class="s10-card" style="--ph:' +
  (o.ph || 190) +
  'px">' +
  chartHead(
    'Lines',
    'added above the line, removed below it',
    '<span class="a-ib">' + ic('table-2') + '</span>',
  ) +
  '<div class="s10-plot">' +
  yAxis(['+700', '0', '−700']) +
  '<div class="s10-p" style="border-bottom:0"><i class="gl" style="top:0"></i><i class="gl" style="top:50%;opacity:1"></i><i class="gl" style="bottom:0"></i>' +
  mirror() +
  '</div>' +
  xAxis() +
  '</div></div>';
const chartThreads = (o = {}) =>
  '<div class="s10-card" style="--ph:' +
  (o.ph || 190) +
  'px">' +
  chartHead(
    'Threads',
    'started per day',
    '<span class="a-ib">' + ic('table-2') + '</span>',
  ) +
  '<div class="s10-plot">' +
  yAxis(['10', '5', '0']) +
  '<div class="s10-p">' +
  grid(1) +
  colsThreads() +
  '</div>' +
  xAxis() +
  '</div></div>';
const tokFig = () =>
  '<div class="s10-fig">' +
  [
    ['Tokens in', '1.62M'],
    ['Tokens out', '388k'],
    ['Cache read', '28.4M'],
    ['Cache written', '2.1M'],
    ['Thinking', '—'],
    ['Cache hit rate', '95%'],
  ]
    .map(
      ([l, v]) =>
        '<div><div class="l">' +
        l +
        '</div><div class="v">' +
        v +
        '</div></div>',
    )
    .join('') +
  '</div>';
const BD = {
  agent: [
    ['claude', '$268.40', 65, '1.9M', '812', '39h'],
    ['codex', '$96.10', 23, '640k', '301', '14h'],
    ['cursor', '—', 0, '410k', '127', '8h'],
  ],
  model: [
    ['fable', '$212.00', 51, '1.1M', '410', '24h'],
    ['sonnet', '$96.40', 23, '920k', '402', '18h'],
    ['gpt-5-codex', '$96.10', 23, '640k', '301', '14h'],
    ['Model not reported', '$8.10', 2, '290k', '127', '5h'],
  ],
  project: [
    ['Atlas', '$248.10', 60, '1.7M', '790', '36h'],
    ['Docs site', '$74.30', 18, '520k', '210', '11h'],
    ['Mobile app', '$52.00', 13, '410k', '160', '9h'],
    ['No project', '$38.20', 9, '320k', '80', '5h'],
  ],
  team: [
    ['Dev Team', '$301.20', 73, '2.2M', '930', '44h'],
    ['Bug bash', '$41.00', 10, '310k', '140', '7h'],
  ],
  thread: [
    [
      'Refund flow: two approvals over $500',
      '$38.20',
      9,
      '286k',
      '64',
      '4h 10m',
    ],
    ['Rate limit the webhook endpoint', '$31.80', 8, '240k', '51', '3h 02m'],
    ['Export invoices as CSV', '$27.40', 7, '212k', '47', '2h 40m'],
    ['Flaky e2e on Safari', '$19.90', 5, '160k', '38', '1h 55m'],
    ['Seed script cleanup', '$12.10', 3, '96k', '22', '48m'],
  ],
};
const DIM = ['Agent', 'Model', 'Project', 'Team', 'Thread'];
const bdCols = 'minmax(0,1.6fr) 84px minmax(60px,1fr) 72px 60px 70px';
const bdTable = (key, o = {}) => {
  const rows = BD[key];
  const cols = o.cols || bdCols;
  const narrow = o.narrow;
  return (
    '<div class="s10-tb" style="--cols:' +
    cols +
    '"><div class="r h"><div>' +
    key.charAt(0).toUpperCase() +
    key.slice(1) +
    '</div><div class="rt">Spent</div><div>Share</div>' +
    (narrow
      ? ''
      : '<div class="rt">Tokens</div><div class="rt">Turns</div><div class="rt">Time</div>') +
    '</div>' +
    rows
      .map(
        ([n, c, s, t, tu, ti]) =>
          '<div class="r"><div>' +
          (key === 'project' && n !== 'No project'
            ? '<i class="l-gd" style="display:inline-block;margin-right:7px;background:' +
              (n === 'Atlas' ? pcA : n === 'Docs site' ? pcD : '#93c89b') +
              '"></i>'
            : '') +
          n +
          '</div><div class="rt">' +
          (c === '—'
            ? '<span class="fa" title="cursor reported no cost">—</span>'
            : c) +
          '</div><div class="row" style="gap:8px">' +
          (c === '—'
            ? '<span class="fa" style="font-size:11.5px">cost not reported</span>'
            : '<div class="s10-bar grow"><i style="width:' +
              s +
              '%"></i></div><span class="num fa" style="width:28px;text-align:right;font-size:11.5px">' +
              s +
              '%</span>') +
          '</div>' +
          (narrow
            ? ''
            : '<div class="rt">' +
              t +
              '</div><div class="rt">' +
              tu +
              '</div><div class="rt">' +
              ti +
              '</div>') +
          '</div>',
      )
      .join('') +
    '</div>' +
    (key === 'thread'
      ? '<div style="padding-top:8px">' + btn('Show all 108', 'g') + '</div>'
      : '')
  );
};
const breakdown = (key, o = {}) =>
  '<div class="s10-card">' +
  chartHead(
    'Where it went',
    '',
    seg(DIM, key.charAt(0).toUpperCase() + key.slice(1)),
  ) +
  bdTable(key, o) +
  (o.lessons === false
    ? ''
    : '<div style="font-size:12px;color:var(--tx3);margin-top:10px"><span style="color:var(--tx);font-weight:500">Lessons</span> — reflections spent $4.10 · check $0.90 in this period.</div>') +
  '</div>';
const outcomes = () =>
  '<div class="s10-three"><div class="s10-card"><div class="s10-t" style="background:none;padding:0;height:auto"><div class="l">Threads with goals</div><div class="v" style="font-size:20px">62%</div><div class="s" style="max-width:none">67 of 108 threads</div></div></div><div class="s10-card"><div class="s10-t" style="background:none;padding:0;height:auto"><div class="l">Goals achieved</div><div class="v" style="font-size:20px">86%</div><div class="s" style="max-width:none">142 of 165, open ones count as not achieved</div></div></div><div class="s10-card"><div class="l" style="font-size:12px;color:var(--tx2)">Thread outcomes</div><div class="s10-seg" style="margin:12px 0 8px"><i style="width:74%;background:var(--ok)"></i><i style="width:17%;background:var(--tx3)"></i><i style="width:9%;background:var(--bad)"></i></div><div class="s10-lg" style="font-size:11.5px;gap:10px"><span>' +
  ic('check', 'xs ok') +
  '80 done</span><span>' +
  ic('minus', 'xs fa') +
  '18 partial</span><span>' +
  ic('x', 'xs bad') +
  '10 failed</span></div></div></div>';
const tools = (o = {}) => {
  const tb = (title, rows) =>
    '<div class="s10-card">' +
    chartHead(title, '') +
    '<div class="s10-tb" style="--cols:minmax(0,1.4fr) 64px 84px 64px"><div class="r h"><div>Name</div><div class="rt">Calls</div><div class="rt">Errors</div><div class="rt">Time</div></div>' +
    rows
      .map(
        ([n, c, e, t]) =>
          '<div class="r"><div style="font-family:var(--mono);font-size:12px">' +
          n +
          '</div><div class="rt">' +
          c +
          '</div><div class="rt">' +
          e +
          '</div><div class="rt">' +
          t +
          '</div></div>',
      )
      .join('') +
    '</div></div>';
  return (
    '<div class="' +
    (o.one ? '' : 's10-two') +
    '" ' +
    (o.one ? 'style="display:flex;flex-direction:column;gap:12px"' : '') +
    '>' +
    tb('Tools', [
      ['Bash', '4,210', '2%', '9h 12m'],
      ['Edit', '2,866', '0%', '41m'],
      ['Read', '2,140', '0%', '18m'],
      ['Grep', '1,032', '1%', '11m'],
    ]) +
    tb('MCP servers', [
      ['geniro', '1,904', '0%', '22m'],
      ['linear', '286', '5%', '9m'],
      ['playwright', '154', '11%', '1h 04m'],
      ['github', '97', '3%', '6m'],
    ]) +
    '</div>'
  );
};
const PER = ['Today', '7 days', '30 days', '90 days', 'All time'];
const hd = (o = {}) =>
  '<div class="s10-hd"><div><span class="crumb">Stats</span><span class="fa" style="font-size:12.5px;white-space:nowrap">' +
  (o.short ? '' : 'Oct 31 – Nov 29') +
  '</span><span class="grow"></span>' +
  seg(
    o.short ? ['Today', '7d', '30d', '90d', 'All'] : PER,
    o.short ? '30d' : '30 days',
  ) +
  '</div></div>';
const main = (body, o = {}) =>
  '<div class="pg-main" style="border-radius:' +
  (o.r || 10) +
  'px 0 0 0">' +
  hd(o) +
  '<div class="s10-bd"><div>' +
  body +
  '</div></div></div>';
const S = {
  deskA: (pal, th) =>
    desk(
      pal,
      th,
      'Stats, десктоп: главные цифры и расход по дням',
      'chart-column',
      main(
        kpis('spend') + sub() + chartSpend({ ph: 200 }) + breakdown('agent'),
      ),
    ),
  deskB: (pal, th) =>
    desk(
      pal,
      th,
      'Stats, десктоп: куда ушло, токены, результаты и инструменты',
      'chart-column',
      main(breakdown('project') + tokFig() + outcomes() + tools()),
    ),
  tab: (pal, th) =>
    tablet(
      pal,
      th,
      'Stats, планшет: выбраны треды',
      'chart-column',
      main(
        kpis('threads') +
          sub() +
          chartThreads({ ph: 170 }) +
          breakdown('team', {
            cols: 'minmax(0,1.4fr) 76px minmax(60px,1fr) 64px 52px 60px',
          }) +
          tokFig() +
          chartTokens({ ph: 150 }),
        { r: 12 },
      ),
    ),
  phoneA: (pal, th) =>
    phone(
      pal,
      th,
      'Stats, телефон: главные цифры и график',
      '<div class="ap-h"><span class="ap-ib" style="margin-left:-10px">' +
        ic('chevron-left', 'l') +
        '</span><span class="ttl grow">Stats</span><span class="l-q on" style="height:30px;border-radius:15px;padding:0 12px;font-size:13.5px">30 days' +
        ic('chevron-down', 'xs') +
        '</span></div><div class="ap-pg2" style="gap:12px;padding-top:6px">' +
        kpis('spend') +
        sub() +
        chartSpend({ ph: 150, show: -1 })
          .replace(
            '<span class="n">per day · Oct 31 – Nov 29</span>',
            '<span class="n">per day</span>',
          )
          .replace(seg(['Per day', 'Running total'], 'Per day'), '') +
        '</div>' +
        phoneTabs('More'),
    ),
  phoneB: (pal, th) =>
    phone(
      pal,
      th,
      'Stats, телефон: куда ушло и результаты',
      pBack('Stats', '30 days · Oct 31 – Nov 29', '') +
        '<div class="ap-pg2" style="gap:12px;padding-top:12px"><div class="s10-card"><div class="s10-ch"><b>Where it went</b><span class="grow"></span><span class="l-q on" style="height:28px">Project' +
        ic('chevron-down', 'xs') +
        '</span></div>' +
        bdTable('project', {
          narrow: true,
          cols: 'minmax(0,1.3fr) 76px minmax(70px,1fr)',
        }) +
        '</div><div class="s10-card"><div class="l" style="font-size:13px;color:var(--tx2)">Thread outcomes</div><div class="s10-seg" style="margin:12px 0 8px"><i style="width:74%;background:var(--ok)"></i><i style="width:17%;background:var(--tx3)"></i><i style="width:9%;background:var(--bad)"></i></div><div class="s10-lg" style="font-size:12.5px;gap:12px"><span>' +
        ic('check', 'xs ok') +
        '80 done</span><span>' +
        ic('minus', 'xs fa') +
        '18 partial</span><span>' +
        ic('x', 'xs bad') +
        '10 failed</span></div></div><div class="s10-sub"><span><b>62%</b> of threads had goals</span><span><b>86%</b> of goals achieved</span></div></div>' +
        phoneTabs('More'),
    ),
  phoneC: (pal, th) =>
    phone(
      pal,
      th,
      'Stats, телефон: токены и инструменты',
      pBack('Stats', '30 days · Oct 31 – Nov 29', '') +
        '<div class="ap-pg2" style="gap:12px;padding-top:12px">' +
        tokFig() +
        chartTokens({ ph: 130 }) +
        '<div class="s10-card">' +
        chartHead('Tools', '') +
        '<div class="s10-tb" style="--cols:minmax(0,1.3fr) 60px 64px"><div class="r h"><div>Name</div><div class="rt">Calls</div><div class="rt">Errors</div></div>' +
        [
          ['Bash', '4,210', '2%'],
          ['Edit', '2,866', '0%'],
          ['playwright', '154', '11%'],
        ]
          .map(
            ([n, c, e]) =>
              '<div class="r"><div style="font-family:var(--mono);font-size:12.5px">' +
              n +
              '</div><div class="rt">' +
              c +
              '</div><div class="rt">' +
              e +
              '</div></div>',
          )
          .join('') +
        '</div></div></div>' +
        phoneTabs('More'),
    ),
};
const sk = (w, h, st) =>
  '<i class="s10-sk" style="width:' +
  w +
  ';height:' +
  h +
  'px;' +
  (st || '') +
  '"></i>';
const specs = (pal, th) => {
  const w = wrapper(pal, th);
  const g = [
    [
      'Главные цифры',
      [
        w(
          880,
          'Четыре главные цифры с ходом по дням; нажатая выбирает, что рисует график ниже. Остальное — одной строкой.',
          kpis('spend') + '<div style="height:14px"></div>' + sub(),
        ),
        w(
          460,
          'Не измерено — прочерк и причина, а не ноль; пустой период; загрузка той же высоты.',
          '<div class="s10-k" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
            tile('Spent', '—', '', null, { note: 'cursor reported no cost' }) +
            tile('Threads', '0', 'nothing ran today', null) +
            '<div class="s10-t">' +
            sk('64px', 10) +
            sk('110px', 22, 'margin-top:10px') +
            sk('84px', 9, 'margin-top:9px') +
            '</div><div class="s10-t">' +
            sk('54px', 10) +
            sk('80px', 22, 'margin-top:10px') +
            sk('96px', 9, 'margin-top:9px') +
            '</div></div>',
        ),
        w(
          460,
          'Период — в шапке; рядом сказано, какие это даты. На узком окне подписи короче.',
          '<div style="display:flex;flex-direction:column;gap:8px"><div class="s10-hd" style="background:var(--bg2);border-bottom:0;border-radius:8px"><div style="padding:0 12px 0 16px"><span class="crumb">Stats</span><span class="fa" style="font-size:12.5px">Nov 23 – 29</span><span class="grow"></span>' +
            seg(['Today', '7d', '30d', '90d', 'All'], '7d') +
            '</div></div><div class="s10-hd" style="background:var(--bg2);border-bottom:0;border-radius:8px"><div style="padding:0 12px 0 16px"><span class="crumb">Stats</span><span class="fa" style="font-size:12.5px">since Aug 4</span><span class="grow"></span>' +
            seg(['Today', '7d', '30d', '90d', 'All'], 'All') +
            '</div></div></div>',
        ),
      ],
    ],
    [
      'График',
      [
        w(
          880,
          'Расход по дням: тонкие столбцы одного цвета, сплошные волосяные линии сетки. Наведите на столбец — день и его цифры.',
          chartSpend({ ph: 190 }),
        ),
        w(
          880,
          'Тот же блок, «Running total»: одна линия, значение подписано на конце. Отдельного графика внизу страницы больше нет.',
          chartTotal({ ph: 190 }),
        ),
        w(
          880,
          'Токены: два ряда, поэтому есть легенда. Цвета пары проверены на различимость при нарушениях цветового зрения.',
          chartTokens({ ph: 190, show: 12 }),
        ),
        w(
          880,
          'Строки кода: добавленные — вверх от нуля, удалённые — вниз. Направление видно без цвета.',
          chartLines({ ph: 190 }),
        ),
        w(
          520,
          'Тот же график таблицей — по кнопке в углу блока.',
          '<div class="s10-card">' +
            chartHead(
              'Spend',
              'per day',
              seg(['Per day', 'Running total'], 'Per day') +
                '<span class="a-ib act">' +
                ic('table-2') +
                '</span>',
            ) +
            '<div class="s10-tb" style="--cols:minmax(0,1fr) 80px 70px 80px"><div class="r h"><div>Day</div><div class="rt">Spent</div><div class="rt">Threads</div><div class="rt">Tokens</div></div>' +
            [29, 28, 27, 26]
              .map(
                (i) =>
                  '<div class="r"><div>' +
                  day(i) +
                  '</div><div class="rt">$' +
                  SPEND[i].toFixed(2) +
                  '</div><div class="rt">' +
                  THREADS[i] +
                  '</div><div class="rt">' +
                  Math.round(TIN[i] + TOUT[i]) +
                  'k</div></div>',
              )
              .join('') +
            '</div><div style="padding-top:8px">' +
            btn('Show all 30', 'g') +
            '</div></div>',
        ),
      ],
    ],
    [
      'Куда ушло',
      [
        w(
          880,
          'Один список с переключателем разреза вместо пяти узких колонок: имена не режутся, видны токены, ходы и время. Агент без цены — прочерк с причиной.',
          breakdown('agent'),
        ),
        w(
          880,
          'По моделям и по тредам.',
          '<div style="display:flex;flex-direction:column;gap:12px">' +
            breakdown('model', { lessons: false }) +
            breakdown('thread', { lessons: false }) +
            '</div>',
        ),
      ],
    ],
    [
      'Токены, результаты, инструменты',
      [
        w(880, 'Токены — одной полосой из шести цифр.', tokFig()),
        w(
          880,
          'Цели и исходы тредов: исход — одна полоса из трёх частей, каждая подписана значком и словом.',
          outcomes(),
        ),
        w(880, 'Инструменты и MCP-серверы.', tools()),
        w(
          460,
          'Ничего не вызывалось и период без запусков.',
          '<div style="display:flex;flex-direction:column;gap:10px"><div class="s10-card">' +
            chartHead('Tools', '') +
            '<div class="fa" style="font-size:12.5px;padding:4px 0 6px">No tool calls recorded in this period.</div></div><div class="emp6" style="background:var(--bg3);border-radius:10px;padding:24px 16px">' +
            ic('chart-column', 'l fa') +
            '<b>Nothing ran in this period</b><span>Pick a longer period, or start a chat.</span></div></div>',
        ),
      ],
    ],
  ];
  return g
    .map(
      ([h, list]) =>
        '<h3 class="sph">' +
        h +
        '</h3><div class="spx">' +
        list.join('') +
        '</div>',
    )
    .join('');
};
const img = (f, alt, cap) =>
  '<figure><img src="' +
  CUR +
  '/' +
  f +
  '" alt="' +
  alt +
  '"><figcaption>' +
  cap +
  '</figcaption></figure>';
const page = (pal, th) =>
  [
    pageHead('Редизайн Geniro — шаг 10', css10),
    '<div class="eyebrow">Редизайн Geniro · шаг 10 из 13</div>',
    '<h1>Stats</h1>',
    '<p class="lead">Те же цифры, что сейчас, но с порядком: четыре главные, один график, один список «куда ушло». Графики на этой странице живые — наведите на столбцы.</p>',
    themeBar,
    '<section style="margin-top:8px"><h2>Экраны</h2><div class="two">',
    figc(
      1280,
      800,
      S.deskA(pal, th),
      'Десктоп 1280 × 800: главные цифры, расход по дням, начало списка «куда ушло». Данные синтетические.',
    ),
    figc(
      1280,
      800,
      S.deskB(pal, th),
      'Десктоп, ниже по странице: разрез по проектам, токены, цели и исходы, инструменты.',
    ),
    '</div><div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">',
    figc(
      834,
      1112,
      S.tab(pal, th),
      'Планшет: выбрана цифра «Threads», график рисует её',
      'tabf',
    ),
    figc(
      390,
      844,
      S.phoneA(pal, th),
      'Телефон: цифры 2 × 2 и график (раздел More)',
    ),
    figc(390, 844, S.phoneB(pal, th), 'Телефон: куда ушло и исходы'),
    '</div><div class="ph3">',
    figc(390, 844, S.phoneC(pal, th), 'Телефон: токены и инструменты'),
    '</div></section>',
    '<section><h2>Что остаётся и что меняется</h2><div class="rule">',
    '<div><h3>Остаётся</h3><ul><li>Все цифры и все пять периодов; каждая цифра — от daemon, по всей истории.</li><li>Неизмеренное показывается прочерком с причиной, а не нулём.</li><li>Разрезы по агенту, модели, проекту, команде и треду; строка о расходе на уроки.</li><li>Таблицы инструментов и MCP-серверов.</li></ul></div>',
    '<div><h3>Меняется</h3><ul><li>Вместо четырнадцати равных плиток — четыре главные цифры с ходом по дням и строка остальных.</li><li>Плитка выбирает, что рисует график; отдельного переключателя из шести кнопок нет.</li><li>«Per day» и «Running total» — один блок с переключателем, а не два графика в разных концах страницы.</li><li>Пять узких колонок разрезов — один список во всю ширину.</li><li>Деньги рисуются нейтральным цветом: карамель оставлена для «нужно внимание». Токены — пара синий и аквамарин.</li><li>Сетка — сплошные волосяные линии вместо пунктира; столбцы тонкие.</li></ul></div>',
    '</div></section>',
    '<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>',
    specs(pal, th),
    '</section>',
    '<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 10 принят» в чате или напишите, что поправить.</p><div class="qs"><div>',
    '<fieldset class="q"><legend>1. Главные цифры</legend>' +
      optc(
        'st-kpi',
        'hero',
        'Четыре главные с ходом по дням и строка остальных',
        '',
        true,
      ) +
      optc('st-kpi', 'tiles', 'Четырнадцать равных плиток', 'Как сейчас.') +
      '</fieldset>',
    '<fieldset class="q"><legend>2. Что рисует график</legend>' +
      optc(
        'st-metric-pick',
        'tiles',
        'Выбирается нажатием на главную цифру',
        '',
        true,
      ) +
      optc(
        'st-metric-pick',
        'switch',
        'Отдельный переключатель над графиком',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>3. Разрезы «куда ушло»</legend>' +
      optc(
        'st-breakdown',
        'table',
        'Один список с переключателем разреза',
        '',
        true,
      ) +
      optc(
        'st-breakdown',
        'columns',
        'Пять колонок рядом',
        'Как сейчас; видно всё сразу, но имена режутся.',
      ) +
      '</fieldset>',
    '</div><div>',
    '<fieldset class="q"><legend>4. Нарастающий итог</legend>' +
      optc(
        'st-cumulative',
        'toggle',
        'В том же блоке: «Per day / Running total»',
        '',
        true,
      ) +
      optc(
        'st-cumulative',
        'separate',
        'Отдельный график внизу страницы',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>5. Цвет денег на графиках</legend>' +
      optc(
        'st-money-color',
        'ink',
        'Нейтральный; карамель только для «нужно внимание»',
        'Следует из выбранной палитры Ink.',
        true,
      ) +
      optc(
        'st-money-color',
        'caramel',
        'Карамель, как сейчас',
        'Тогда карамель значит и «деньги», и «внимание».',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>6. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 10" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>',
    '</div></div></section>',
    '<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p><div class="shots5" style="grid-template-columns:repeat(3,minmax(0,1fr))">',
    img(
      'd-stats-1.png',
      'Сейчас: верх страницы Stats',
      'Четырнадцать плиток в трёх рамках и график с шестью кнопками',
    ),
    img(
      'd-stats-2.png',
      'Сейчас: разрезы',
      'Пять узких колонок разрезов: имена обрезаны',
    ),
    img(
      'd-stats-3.png',
      'Сейчас: низ страницы',
      'Нарастающий итог и токены — отдельными графиками внизу',
    ),
    '</div></section>',
    '<section><h2>Дальше</h2><p class="lead">Шаг 11 — Settings: одиннадцать разделов.</p></section>',
    pageFoot(),
  ].join('\n');
fs.writeFileSync(
  path.join(__dirname, '..', 'step-10-stats.html'),
  page(process.argv[3] || 'ink', process.argv[4] || 'dark'),
);
if (process.argv[2]) {
  if (process.argv[5]) CUR = process.argv[5];
  const out = page(process.argv[3] || 'ink', process.argv[4] || 'dark');
  fs.writeFileSync(process.argv[2], out);
  console.log(JSON.stringify({ bytes: out.length }));
}
