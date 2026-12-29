// Generator for the step-0 mock page. Run inside a JS context: defines M, then M.page0(theme) returns the HTML.
const M = {};
M.ic = (n, c = '') => `<i data-lucide="${n}" class="ic ${c}"></i>`;
M.av = (k, extra = '') =>
  `<span class="av ${k} ${extra}">${{ m: 'M', k: 'K', t: 'T', u: 'S' }[k]}</span>`;
M.cssBase =
  "\n.mk{--sans:'Inter',ui-sans-serif,system-ui,-apple-system,sans-serif;--mono:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;--serif:'Newsreader','Iowan Old Style',Georgia,serif;\n  font-family:var(--font);font-size:13px;line-height:1.45;color:var(--tx);text-align:left;-webkit-font-smoothing:antialiased;letter-spacing:0;font-weight:400;cursor:default;user-select:none}\n.mk *{box-sizing:border-box;margin:0;padding:0}\n.mk b{font-weight:600}\n.mk .ic{width:16px;height:16px;stroke-width:1.75;flex:none;display:block}\n.mk .ic.s{width:14px;height:14px}.mk .ic.xs{width:12px;height:12px}.mk .ic.l{width:20px;height:20px}\n.mk .av{width:20px;height:20px;border-radius:50%;display:inline-grid;place-items:center;font:600 10px/1 var(--sans);color:#1b1a18;flex:none}\n.mk .av.m{background:#b9a0da}.mk .av.k{background:#88aede}.mk .av.t{background:#93c89b}.mk .av.u{background:#b3ada2}\n.mk .av.lg{width:28px;height:28px;font-size:12px}\n.mk .avs{display:flex}.mk .avs .av{box-shadow:0 0 0 2px var(--avs-ring,var(--bg2))}.mk .avs .av+.av{margin-left:-6px}\n.mk .spin{width:12px;height:12px;border-radius:50%;border:1.5px solid var(--ac);border-right-color:transparent;animation:mk-spin 1s linear infinite;flex:none;display:block}\n@keyframes mk-spin{to{transform:rotate(360deg)}}\n.mk .shim{background:linear-gradient(90deg,var(--tx2) 0%,var(--tx) 45%,var(--tx2) 90%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:mk-shim 2.4s linear infinite}\n@keyframes mk-shim{from{background-position:200% 0}to{background-position:0 0}}\n@media (prefers-reduced-motion:reduce){.mk .spin,.mk .shim{animation:none}.mk .shim{color:var(--tx2);background:none}}\n.mk .row{display:flex;align-items:center;gap:8px;min-width:0}\n.mk .tr{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}\n.mk .grow{flex:1;min-width:0}\n.mk .num{font-variant-numeric:tabular-nums}\n.mk .nw{white-space:nowrap}\n.mk .ok{color:var(--ok)}.mk .bad{color:var(--bad)}.mk .acc{color:var(--ac)}.mk .mu{color:var(--tx2)}.mk .fa{color:var(--tx3)}\n.mk .kbd{font:500 10.5px/16px var(--mono);color:var(--tx3);border:1px solid var(--line);border-radius:4px;padding:0 4px;white-space:nowrap}\n.mk .lights{display:flex;gap:8px;flex:none}.mk .lights i{width:12px;height:12px;border-radius:50%;display:block}\n.mk .lights i:nth-child(1){background:#ff5f57}.mk .lights i:nth-child(2){background:#febc2e}.mk .lights i:nth-child(3){background:#28c840}\n.mk .ring{width:14px;height:14px;border-radius:50%;background:conic-gradient(var(--ac) calc(var(--p)*1%),var(--bg4) 0);-webkit-mask:radial-gradient(circle,transparent 4px,#000 4.5px);mask:radial-gradient(circle,transparent 4px,#000 4.5px);flex:none;display:block}\n.mk .udot{width:7px;height:7px;border-radius:50%;background:var(--ac);display:block}\n.mk.desk{width:1280px;height:800px;background:var(--bg0);border-radius:12px;overflow:hidden;position:relative;display:flex;flex-direction:column}\n.mk.phone{width:390px;height:844px;background:var(--bg2);border-radius:44px;overflow:hidden;position:relative;display:flex;flex-direction:column}\n.mk .sb{height:50px;flex:none;display:flex;align-items:flex-end;justify-content:space-between;padding:0 30px 8px;font:600 15px/1 var(--sans);color:var(--tx)}\n.mk .sb .row{gap:5px}\n.mk .home{height:26px;flex:none;display:grid;place-items:center}.mk .home i{width:134px;height:5px;border-radius:3px;background:var(--tx);opacity:.85;display:block}\n";
M.cssA =
  '\n.mk[data-dir=a]{--font:var(--sans)}\n.mk[data-dir=a][data-th=dark]{--bg0:#111110;--bg1:#171615;--bg2:#1c1b19;--bg3:#252321;--bg4:#2d2b28;--line:rgba(255,255,255,.075);--tx:#eceae4;--tx2:#a39f96;--tx3:#757169;--ac:#dda765;--ac-ink:#201c17;--ac-soft:rgba(221,167,101,.14);--ok:#a5bc80;--bad:#e08a70;--bad-soft:rgba(224,138,112,.14)}\n.mk[data-dir=a][data-th=light]{--bg0:#e8e6de;--bg1:#f1efe8;--bg2:#fbfaf6;--bg3:#ffffff;--bg4:#eae7de;--line:rgba(40,32,18,.1);--tx:#1f1e1a;--tx2:#67635a;--tx3:#958f84;--ac:#a2671f;--ac-ink:#fff;--ac-soft:rgba(162,103,31,.11);--ok:#55752c;--bad:#b4533a;--bad-soft:rgba(180,83,58,.1)}\n.a-tb{height:38px;display:flex;align-items:center;padding:0 14px;flex:none;position:relative}\n.a-cmd{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;height:24px;width:360px;padding:0 6px 0 9px;border-radius:6px;background:var(--bg3);color:var(--tx3);font-size:12px}\n.a-tbr{margin-left:auto;display:flex;align-items:center;gap:14px;color:var(--tx2)}\n.a-need{display:flex;align-items:center;gap:6px;color:var(--ac);font-size:12px;font-weight:500;white-space:nowrap}\n.a-body{flex:1;display:flex;min-height:0}\n.a-rail{width:64px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:2px 0 10px;flex:none}\n.a-ni{width:54px;height:46px;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--tx2);font-size:10px;font-weight:500;position:relative;flex:none}\n.a-ni .ic{width:18px;height:18px}\n.a-ni.on{background:var(--bg4);color:var(--tx)}.a-ni.on .ic{color:var(--ac)}\n.a-badge{position:absolute;top:3px;right:9px;min-width:15px;height:15px;border-radius:8px;background:var(--ac);color:var(--ac-ink);font:700 9.5px/15px var(--sans);text-align:center;padding:0 4px}\n.a-list{width:280px;background:var(--bg1);border-radius:10px 0 0 0;display:flex;flex-direction:column;border-right:1px solid var(--line);flex:none;overflow:hidden}\n.a-lh{height:46px;display:flex;align-items:center;gap:2px;padding:0 8px 0 16px;flex:none}\n.a-lh b{font-size:14px}\n.a-ib{width:28px;height:28px;border-radius:6px;display:grid;place-items:center;color:var(--tx2);flex:none}\n.a-sec{display:flex;align-items:center;gap:6px;padding:12px 16px 5px;font-size:11.5px;font-weight:500;color:var(--tx3)}\n.a-sec.need{color:var(--ac)}\n.a-row{margin:0 6px;padding:7px 10px;border-radius:8px;display:flex;flex-direction:column;gap:2px}\n.a-row.on{background:var(--bg4)}\n.a-st{width:14px;display:grid;place-items:center;flex:none}\n.a-rt{font-size:13px;font-weight:500}.a-rt.rd{font-weight:400;color:var(--tx2)}\n.a-time{font-size:11.5px;color:var(--tx3);white-space:nowrap}\n.a-sub{font-size:12px;color:var(--tx2);padding-left:22px}\n.a-pr{display:inline-flex;align-items:center;gap:3px;font-size:11.5px;color:var(--tx2);white-space:nowrap}\n.a-main{flex:1;min-width:0;background:var(--bg2);display:flex;flex-direction:column}\n.a-mh{height:46px;display:flex;align-items:center;gap:10px;padding:0 12px 0 20px;border-bottom:1px solid var(--line);flex:none}\n.a-mh .t{font-size:14px;font-weight:600}\n.a-pillst{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:11px;background:var(--ac-soft);color:var(--ac);font-size:12px;font-weight:500;white-space:nowrap}\n.a-scroll{flex:1;min-height:0;overflow:hidden;display:flex;justify-content:center;padding:18px 20px 0}\n.a-col{width:720px;display:flex;flex-direction:column;gap:12px}\n.a-user{align-self:flex-end;max-width:520px;display:flex;flex-direction:column;align-items:flex-end;gap:3px}\n.a-bub{background:var(--bg4);border-radius:12px 12px 4px 12px;padding:9px 13px;font-size:14px;line-height:1.5}\n.a-meta{font-size:11px;color:var(--tx3)}\n.a-line{display:flex;align-items:center;gap:7px;color:var(--tx2);font-size:12.5px;min-width:0}\n.a-line .ic{color:var(--tx3)}\n.a-prose{font-size:14px;line-height:1.6}\n.a-who{display:flex;align-items:center;gap:7px;font-size:12.5px;margin-bottom:4px}.a-who span{color:var(--tx3)}\n.a-team{background:var(--bg3);border-radius:10px;overflow:hidden}\n.a-team-h{display:flex;align-items:center;gap:8px;height:34px;padding:0 12px;font-size:12px;font-weight:500;color:var(--tx2);border-bottom:1px solid var(--line)}\n.a-call{display:flex;align-items:center;gap:12px;padding:9px 12px}\n.a-call+.a-call{border-top:1px solid var(--line)}\n.a-call-av{display:flex;align-items:center;gap:4px;color:var(--tx3);flex:none}\n.a-ct{font-size:13px;font-weight:500}\n.a-cs{font-size:12px;color:var(--tx2);margin-top:1px}\n.a-chip{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;background:var(--bg4);font-size:11.5px;color:var(--tx2);white-space:nowrap;flex:none}\n.a-state{display:inline-flex;align-items:center;justify-content:flex-end;gap:5px;font-size:12px;width:52px;flex:none;white-space:nowrap;color:var(--tx2)}\n.a-state.ok{color:var(--ok)}\n.a-live{display:flex;align-items:center;gap:8px;font-size:12.5px}\n.a-dock{flex:none;display:flex;justify-content:center;padding:10px 20px 16px}\n.a-dock>div{width:720px}\n.a-shelf{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-size:12px}\n.a-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:6px;background:var(--bg3);color:var(--tx);white-space:nowrap}\n.a-pill .ic{color:var(--tx2)}\n.a-stat{display:inline-flex;align-items:center;gap:5px;color:var(--tx2);white-space:nowrap;margin-left:8px}\n.a-comp{background:var(--bg3);border-radius:12px;padding:12px 10px 8px 14px;box-shadow:0 0 0 1px var(--line)}\n.a-ph{color:var(--tx3);font-size:14px;height:36px}\n.a-agent{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px 0 3px;border-radius:12px;background:var(--bg4);font-size:12px;white-space:nowrap}\n.a-stop{width:28px;height:28px;border-radius:8px;background:var(--bad-soft);color:var(--bad);display:grid;place-items:center;flex:none}\n.a-stop .ic{fill:currentColor}\n/* A phone */\n.ap-h{height:52px;display:flex;align-items:center;gap:4px;padding:0 10px 0 18px;flex:none}\n.ap-h .ttl{font-size:22px;font-weight:650;letter-spacing:-.01em}\n.ap-ib{width:36px;height:36px;border-radius:18px;display:grid;place-items:center;color:var(--tx);flex:none}\n.ap-need{margin:4px 14px 6px;padding:11px 12px;border-radius:12px;background:var(--ac-soft);display:flex;align-items:center;gap:10px}\n.ap-need .t{font-size:14px;font-weight:600}.ap-need .s{font-size:12.5px;color:var(--tx2)}\n.ap-btn{height:30px;padding:0 13px;border-radius:15px;background:var(--ac);color:var(--ac-ink);font-size:13px;font-weight:600;display:grid;place-items:center;flex:none}\n.ap-sec{padding:14px 20px 4px;font-size:12px;font-weight:500;color:var(--tx3)}\n.ap-row{padding:9px 20px;display:flex;flex-direction:column;gap:2px}\n.ap-row .a-rt{font-size:15px}.ap-row .a-sub{font-size:13px;padding-left:22px}.ap-row .a-time{font-size:12px}\n.ap-tabs{flex:none;display:flex;border-top:1px solid var(--line);background:var(--bg1);padding:6px 6px 0}\n.ap-tab{flex:1;height:48px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:10.5px;font-weight:500;color:var(--tx3);position:relative}\n.ap-tab .ic{width:22px;height:22px}\n.ap-tab.on{color:var(--tx)}.ap-tab.on .ic{color:var(--ac)}\n.ap-tab .a-badge{top:2px;right:calc(50% - 20px)}\n.ap-th{height:54px;display:flex;align-items:center;gap:6px;padding:0 14px 0 6px;border-bottom:1px solid var(--line);flex:none}\n.ap-th .t{font-size:15px;font-weight:600}\n.ap-th .s{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tx2)}\n.ap-body{flex:1;min-height:0;overflow:hidden;padding:14px 16px 0;display:flex;flex-direction:column;gap:12px}\n.ap-body .a-bub{font-size:15px}.ap-body .a-prose{font-size:15px}.ap-body .a-user{max-width:310px}\n.ap-body .a-call{padding:10px 12px;gap:10px;align-items:flex-start}\n.ap-body .a-ct{font-size:14px}.ap-body .a-cs{font-size:12.5px;display:flex;align-items:center;gap:6px;margin-top:3px}\n.ap-shelf{flex:none;display:flex;gap:6px;padding:8px 0 8px 16px;font-size:12.5px;overflow:hidden;-webkit-mask:linear-gradient(90deg,#000 86%,transparent);mask:linear-gradient(90deg,#000 86%,transparent)}\n.ap-shelf .a-pill{height:28px;border-radius:14px;padding:0 11px;flex:none}\n.ap-comp{flex:none;margin:0 12px 6px;background:var(--bg3);border-radius:22px;box-shadow:0 0 0 1px var(--line);display:flex;align-items:center;gap:8px;padding:7px 7px 7px 12px;font-size:15px;color:var(--tx3)}\n.ap-comp .a-stop{width:32px;height:32px;border-radius:16px}\n';
M.chats = {
  'needs': [
    {
      't': 'Fix the login redirect loop',
      's': 'q',
      'time': '6m',
      'sub': 'claude · asks which fix to take',
    },
  ],
  'working': [
    {
      't': 'Checkout: retry failed payments',
      's': 'run',
      'time': '2h 14m',
      'sub': 'Dev Team · Mira is compacting…',
      'pr': '#482',
      'on': true,
    },
    {
      't': 'Migrate billing webhooks to v2',
      's': 'run',
      'time': '12m',
      'sub': 'codex · running the test suite',
    },
  ],
  'recent': [
    {
      't': 'Flaky e2e on Safari',
      's': 'fail',
      'time': '1h',
      'sub': 'cursor · run interrupted',
    },
    {
      't': 'Draft release notes 4.12',
      's': 'unread',
      'time': '20m',
      'sub': 'claude · Notes are ready for review',
    },
    {
      't': 'Refactor the crawler queue',
      's': 'done',
      'time': '3h',
      'sub': 'Dev Team · Merged',
      'pr': '#479',
    },
    {
      't': 'Audit token usage per team',
      's': 'done',
      'time': 'Yesterday',
      'sub': 'claude · Report saved',
    },
    {
      't': 'Seed data for the demo stand',
      's': 'done',
      'time': 'Mon',
      'sub': 'codex · Done',
    },
  ],
};
M.st = (s) =>
  ({
    q: ic('message-circle-question', 's acc'),
    run: '<span class="spin"></span>',
    fail: ic('circle-x', 's bad'),
    unread: '<span class="udot"></span>',
    done: ic('check', 's fa'),
  })[s];
M.aRow = (c, cls = 'a-row') =>
  `<div class="${cls} ${c.on ? 'on' : ''}"><div class="row"><span class="a-st">${M.st(c.s)}</span><span class="tr grow a-rt ${c.s === 'done' ? 'rd' : ''}">${c.t}</span><span class="a-time num">${c.time}</span></div><div class="row a-sub"><span class="tr grow">${c.sub}</span>${c.pr ? `<span class="a-pr">${ic('git-pull-request', 'xs')}${c.pr}</span>` : ''}</div></div>`;
M.nav = [
  ['message-square', 'Chats', 1],
  ['radio-tower', 'Command', 0],
  ['users-round', 'Teams', 0],
  ['square-kanban', 'Tasks', 0],
  ['folder-git-2', 'Projects', 0],
  ['book-open', 'Knowledge', 0],
  ['chart-column', 'Stats', 0],
];
M.statusBar =
  '<div class="sb"><span>9:41</span><span class="row"><i data-lucide="signal" class="ic s"></i><i data-lucide="wifi" class="ic s"></i><i data-lucide="battery-full" class="ic l"></i></span></div>';
M.homeBar = '<div class="home"><i></i></div>';
M.T = {
  'user':
    'Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.',
  'thought':
    'weighing whether the idempotency key belongs to the order or to the attempt',
  'tools': 'Read 2 files, searched code, called 1 MCP tool',
  'prose':
    'The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. I’m splitting the work: Kenji fixes the key derivation, Tess writes the regression test, and a second pass reviews the migration.',
  'calls': [
    {
      'to': 'k',
      'who': 'Kenji · Senior Engineer',
      't': 'Fix the idempotency key in the retry worker',
      'cli': 'claude',
      'state': 'ok',
      'time': '6m',
      'note': 'key now derives from order id + attempt group; 3 files changed',
    },
    {
      'to': 't',
      'who': 'Tess · QA',
      't': 'Regression test for the double charge',
      'cli': 'cursor · 1/3',
      'state': 'run',
      'time': '48s',
      'note': 'running the payment suite…',
    },
    {
      'to': 'k',
      'who': 'Kenji · Senior Engineer',
      't': 'Review the payment_attempts migration',
      'cli': 'claude · 1/2',
      'state': 'run',
      'time': '16s',
      'note': 'reading the migration…',
    },
  ],
  'live': 'Mira is compacting the conversation',
};
M.aCall = (c, phone) =>
  phone
    ? `<div class="a-call"><div class="a-call-av">${av(c.to)}</div><div class="grow"><div class="a-ct">${c.t}</div><div class="a-cs"><span class="tr">${c.who.split(' · ')[0]} · ${c.cli}</span><span class="grow"></span>${c.state === 'ok' ? `<span class="ok row nw" style="gap:4px">${ic('check', 'xs')}${c.time}</span>` : `<span class="row nw" style="gap:5px"><span class="spin"></span>${c.time}</span>`}</div></div></div>`
    : `<div class="a-call"><div class="a-call-av">${av('m')}${ic('arrow-right', 'xs')}${av(c.to)}</div><div class="grow"><div class="a-ct tr">${c.t}</div><div class="a-cs tr">${c.who} — ${c.note}</div></div><span class="a-chip">${c.cli}</span><span class="a-state ${c.state === 'ok' ? 'ok' : ''} num">${c.state === 'ok' ? ic('check', 's') : '<span class="spin"></span>'}${c.time}</span></div>`;
M.deskA = (
  th,
) => `<div class="mk desk" data-dir="a" data-th="${th}" role="img" aria-label="Направление A, десктоп: открытый тред команды">
<div class="a-tb"><span class="lights"><i></i><i></i><i></i></span><div class="a-cmd">${ic('search', 's')}<span class="grow">Search or jump to…</span><span class="kbd">⌘K</span></div><div class="a-tbr"><span class="a-need">${ic('message-circle-question', 's')}1 needs you <span class="kbd">⌘J</span></span>${ic('layers')}${ic('activity')}</div></div>
<div class="a-body">
<div class="a-rail">${M.nav.map(([i, l, n], x) => `<div class="a-ni ${x === 0 ? 'on' : ''}">${ic(i)}<span>${l}</span>${n ? `<span class="a-badge">${n}</span>` : ''}</div>`).join('')}<span class="grow"></span><div class="a-ni">${ic('settings')}<span>Settings</span></div></div>
<div class="a-list"><div class="a-lh"><b class="grow">Chats</b><span class="a-ib">${ic('search')}</span><span class="a-ib">${ic('list-filter')}</span><span class="a-ib">${ic('square-pen')}</span></div>
<div class="a-sec need">Needs you <span class="num">1</span></div>${M.chats.needs.map((c) => M.aRow(c)).join('')}
<div class="a-sec">Working <span class="num">2</span></div>${M.chats.working.map((c) => M.aRow(c)).join('')}
<div class="a-sec">Recent</div>${M.chats.recent.map((c) => M.aRow(c)).join('')}</div>
<div class="a-main"><div class="a-mh"><span class="t tr">Checkout: retry failed payments</span><span class="a-pillst"><span class="spin"></span><span class="num">Running · 2h 14m</span></span><span class="grow"></span><span class="mu num nw" style="font-size:12px">≈ $18.40</span><span class="avs" style="margin:0 4px">${av('m')}${av('k')}${av('t')}</span><span class="a-ib">${ic('file-diff')}</span><span class="a-ib">${ic('globe')}</span><span class="a-ib">${ic('terminal')}</span><span class="a-ib">${ic('panel-right')}</span></div>
<div class="a-scroll"><div class="a-col">
<div class="a-user"><div class="a-bub">${T.user}</div><div class="a-meta num">15:03</div></div>
<div class="a-line">${ic('chevron-right', 's')}<span class="nw">Thought for 12s</span><span class="tr fa">— ${T.thought}</span></div>
<div class="a-line">${ic('chevron-right', 's')}<span class="tr">${T.tools}</span></div>
<div class="a-prose"><div class="a-who">${av('m')}<b>Mira</b><span>Manager</span></div>${T.prose}</div>
<div class="a-team"><div class="a-team-h">${ic('users-round', 's')}<span>Team activity</span><span class="fa" style="font-weight:400">3 calls · 2 running</span></div>${T.calls.map((c) => M.aCall(c)).join('')}</div>
<div class="a-live"><span class="spin"></span><span class="shim">${T.live}</span><span class="fa num">23s · ↑2.1M ↓24k</span></div>
</div></div>
<div class="a-dock"><div><div class="a-shelf"><span class="a-pill">${ic('folder-git-2', 's')}Atlas</span><span class="a-pill">${ic('git-pull-request', 's')}#482 <span class="ok">open</span></span><span class="grow"></span><span class="a-stat num">${ic('list-checks', 's')}Tasks 2/6</span><span class="a-stat num">${ic('flag', 's')}Build 3/7</span><span class="a-stat num">${ic('target', 's')}Goals 5/8</span><span class="a-stat num">${ic('notebook-pen', 's')}Notes 12</span></div>
<div class="a-comp"><div class="a-ph">Working — your message will queue…</div><div class="row">${ic('paperclip', 'mu')}<span class="a-agent">${av('m')}Mira · Manager ${ic('chevron-down', 'xs fa')}</span><span class="ring" style="--p:16"></span><span class="fa num nw" style="font-size:12px">156k / 1M</span><span class="grow"></span><span class="a-stop">${ic('square', 'xs')}</span></div></div></div></div>
</div></div></div>`;
M.phoneListA = (
  th,
) => `<div class="mk phone" data-dir="a" data-th="${th}" role="img" aria-label="Направление A, телефон: список чатов">${M.statusBar}
<div class="ap-h"><span class="ttl grow">Chats</span><span class="ap-ib">${ic('search', 'l')}</span><span class="ap-ib">${ic('list-filter', 'l')}</span><span class="ap-ib">${ic('square-pen', 'l')}</span></div>
<div class="ap-need">${ic('message-circle-question', 'l acc')}<div class="grow"><div class="t tr">Fix the login redirect loop</div><div class="s tr">claude asks which fix to take · 6m</div></div><span class="ap-btn">Answer</span></div>
<div class="ap-sec">Working · 2</div>${M.chats.working.map((c) => M.aRow({ ...c, on: false }, 'ap-row')).join('')}
<div class="ap-sec">Recent</div>${M.chats.recent.map((c) => M.aRow(c, 'ap-row')).join('')}
<span class="grow"></span>
<div class="ap-tabs">${[
  ['message-square', 'Chats', 1],
  ['radio-tower', 'Command', 0],
  ['square-kanban', 'Tasks', 0],
  ['users-round', 'Teams', 0],
  ['ellipsis', 'More', 0],
]
  .map(
    ([i, l, n], x) =>
      `<div class="ap-tab ${x === 0 ? 'on' : ''}">${ic(i)}<span>${l}</span>${n ? `<span class="a-badge">${n}</span>` : ''}</div>`,
  )
  .join('')}</div>
<div style="background:var(--bg1)">${M.homeBar}</div></div>`;
M.phoneThreadA = (
  th,
) => `<div class="mk phone" data-dir="a" data-th="${th}" role="img" aria-label="Направление A, телефон: открытый тред">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${ic('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Checkout: retry failed payments</div><div class="s"><span class="spin"></span><span class="tr num">Running · 2h 14m · ≈ $18.40</span></div></div><span class="avs">${av('m')}${av('k')}${av('t')}</span></div>
<div class="ap-body">
<div class="a-user"><div class="a-bub">${T.user}</div></div>
<div class="a-line">${ic('chevron-right', 's')}<span class="nw">Thought for 12s</span><span class="tr fa">— weighing where the key belongs</span></div>
<div class="a-line">${ic('chevron-right', 's')}<span class="tr">${T.tools}</span></div>
<div class="a-prose"><div class="a-who">${av('m')}<b>Mira</b><span>Manager</span></div>The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. I’m splitting the work between Kenji and Tess.</div>
<div class="a-team"><div class="a-team-h">${ic('users-round', 's')}<span>Team activity</span><span class="fa" style="font-weight:400">3 calls · 2 running</span></div>${T.calls.map((c) => M.aCall(c, true)).join('')}</div>
<div class="a-live"><span class="spin"></span><span class="shim tr">${T.live}</span><span class="fa num nw">23s</span></div>
</div>
<div class="ap-shelf"><span class="a-pill">${ic('folder-git-2', 's')}Atlas</span><span class="a-pill">${ic('git-pull-request', 's')}#482 <span class="ok">open</span></span><span class="a-pill num">${ic('list-checks', 's')}2/6</span><span class="a-pill num">${ic('flag', 's')}Build 3/7</span><span class="a-pill num">${ic('target', 's')}5/8</span></div>
<div class="ap-comp">${ic('plus', 'l mu')}<span class="grow tr">Message queues while working…</span><span class="a-stop">${ic('square', 'xs')}</span></div>
${M.homeBar}</div>`;
M.cssB =
  "\n.mk[data-dir=b]{--font:ui-sans-serif,system-ui,-apple-system,'SF Pro Text','Inter',sans-serif}\n.mk[data-dir=b][data-th=dark]{--bg0:#0c0c0e;--bg2:#0c0c0e;--bg3:rgba(255,255,255,.07);--bg4:rgba(255,255,255,.12);--line:rgba(255,255,255,.1);--edge:rgba(255,255,255,.15);--tx:#f4f3f0;--tx2:#b0ada7;--tx3:#7d7a75;--ac:#eeb46c;--ac2:#ea8f6c;--ac-ink:#241a0e;--ac-soft:rgba(238,180,108,.17);--ok:#a3d48c;--bad:#f39079;--bad-soft:rgba(243,144,121,.2);--glow1:rgba(214,140,60,.26);--glow2:rgba(70,110,170,.24);--sh:0 10px 40px rgba(0,0,0,.45)}\n.mk[data-dir=b][data-th=light]{--bg0:#e6e2da;--bg2:#e6e2da;--bg3:rgba(255,255,255,.56);--bg4:rgba(255,255,255,.9);--line:rgba(60,45,20,.11);--edge:rgba(255,255,255,.95);--tx:#1c1b19;--tx2:#5f5c55;--tx3:#8f8b83;--ac:#aa5f17;--ac2:#c5532f;--ac-ink:#fff;--ac-soft:rgba(176,101,26,.14);--ok:#4d7d35;--bad:#c14a2e;--bad-soft:rgba(193,74,46,.13);--glow1:rgba(240,170,90,.55);--glow2:rgba(140,180,225,.55);--sh:0 10px 34px rgba(80,60,30,.16)}\n.b-bg{position:absolute;inset:0;background:radial-gradient(620px 440px at 10% 0%,var(--glow1),transparent 70%),radial-gradient(720px 520px at 100% 100%,var(--glow2),transparent 70%),var(--bg0)}\n.b-glass{background:var(--bg3);-webkit-backdrop-filter:blur(28px) saturate(1.5);backdrop-filter:blur(28px) saturate(1.5);box-shadow:inset 0 0 0 1px var(--edge),var(--sh)}\n.b-lights{position:absolute;left:20px;top:20px}\n.b-rail{position:absolute;left:22px;top:52px;width:48px;border-radius:24px;padding:6px;display:flex;flex-direction:column;gap:4px;align-items:center}\n.b-ni{width:36px;height:36px;border-radius:18px;display:grid;place-items:center;color:var(--tx2);position:relative}\n.b-ni .ic{width:18px;height:18px}\n.b-ni.on{background:var(--bg4);color:var(--ac)}\n.b-ni .udot{position:absolute;top:5px;right:5px;box-shadow:0 0 0 2px var(--bg0)}\n.b-sep{width:20px;height:1px;background:var(--line);margin:3px 0}\n.b-side{position:absolute;left:88px;top:12px;bottom:12px;width:292px;border-radius:22px;padding:14px 8px 8px;display:flex;flex-direction:column;overflow:hidden}\n.b-sh{display:flex;align-items:center;gap:4px;padding:0 4px 0 10px;height:30px}\n.b-sh b{font-size:17px;font-weight:650;letter-spacing:-.01em}\n.b-ib{width:30px;height:30px;border-radius:15px;display:grid;place-items:center;color:var(--tx2);flex:none}\n.b-search{margin:10px 4px 2px;height:32px;border-radius:16px;background:var(--bg4);display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--tx3);font-size:13px}\n.b-sec{padding:14px 12px 5px;font-size:11.5px;font-weight:600;color:var(--tx3)}\n.b-sec.need{color:var(--ac)}\n.b-row{padding:8px 10px;border-radius:14px;display:flex;flex-direction:column;gap:2px}\n.b-row.on{background:var(--bg4);box-shadow:inset 0 0 0 1px var(--edge)}\n.b-row .a-rt{font-size:13.5px}.b-row .a-sub{font-size:12px;color:var(--tx2);padding-left:22px}.b-row .a-time{font-size:11.5px;color:var(--tx3);white-space:nowrap}\n.b-row .a-st{width:14px;display:grid;place-items:center;flex:none}.b-row .a-pr{display:inline-flex;align-items:center;gap:3px;font-size:11.5px;color:var(--tx2);white-space:nowrap}\n.b-row .rd{font-weight:400;color:var(--tx2)}\n.b-main{position:absolute;left:392px;right:14px;top:0;bottom:0;display:flex;flex-direction:column;align-items:center}\n.b-top{position:absolute;left:0;right:0;top:12px;display:flex;align-items:center;gap:10px}\n.b-tp{height:40px;border-radius:20px;display:flex;align-items:center;gap:10px;padding:0 14px;min-width:0}\n.b-tp .t{font-size:14px;font-weight:600}\n.b-st{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ac);font-weight:500;white-space:nowrap}\n.b-col{width:700px;margin-top:74px;display:flex;flex-direction:column;gap:13px;flex:1;min-height:0}\n.b-user{align-self:flex-end;max-width:500px}\n.b-bub{background:var(--ac-soft);box-shadow:inset 0 0 0 1px var(--edge);border-radius:20px 20px 6px 20px;padding:10px 15px;font-size:14px;line-height:1.5}\n.b-line{display:flex;align-items:center;gap:7px;color:var(--tx2);font-size:12.5px;min-width:0}\n.b-prose{font-size:14.5px;line-height:1.6}\n.b-who{display:flex;align-items:center;gap:7px;font-size:12.5px;margin-bottom:4px}.b-who span{color:var(--tx3)}\n.b-team{border-radius:18px;overflow:hidden}\n.b-team .a-team-h{display:flex;align-items:center;gap:8px;height:36px;padding:0 14px;font-size:12px;font-weight:600;color:var(--tx2)}\n.b-call{display:flex;align-items:center;gap:12px;padding:9px 14px;border-top:1px solid var(--line)}\n.b-call .a-call-av{display:flex;align-items:center;gap:4px;color:var(--tx3);flex:none}\n.b-call .a-ct{font-size:13.5px;font-weight:500}.b-call .a-cs{font-size:12px;color:var(--tx2);margin-top:1px}\n.b-chip{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:11px;background:var(--bg4);font-size:11.5px;color:var(--tx2);white-space:nowrap;flex:none}\n.b-state{display:inline-flex;align-items:center;justify-content:flex-end;gap:5px;font-size:12px;width:52px;flex:none;white-space:nowrap;color:var(--tx2)}\n.b-live{display:flex;align-items:center;gap:8px;font-size:12.5px}\n.b-dock{position:absolute;bottom:14px;width:720px}\n.b-shelf{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-size:12px}\n.b-pill{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 11px;border-radius:14px;white-space:nowrap;color:var(--tx);flex:none}\n.b-pill .ic{color:var(--tx2)}\n.b-comp{border-radius:26px;padding:8px 8px 8px 16px;display:flex;align-items:center;gap:10px}\n.b-comp .ph{color:var(--tx3);font-size:14.5px}\n.b-agent{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 4px;border-radius:14px;background:var(--bg4);font-size:12px;white-space:nowrap;flex:none}\n.b-stop{width:36px;height:36px;border-radius:18px;background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--ac-ink);display:grid;place-items:center;flex:none}\n.b-stop .ic{fill:currentColor}\n/* B phone */\n.bp{background:transparent}\n.bp-h{display:flex;align-items:flex-end;gap:8px;padding:6px 16px 8px 20px;flex:none;position:relative}\n.bp-h .ttl{font-size:32px;font-weight:700;letter-spacing:-.02em;line-height:1.1}\n.bp-cb{width:40px;height:40px;border-radius:20px;display:grid;place-items:center;color:var(--tx);flex:none}\n.bp-need{margin:6px 14px 4px;padding:12px 12px 12px 14px;border-radius:20px;display:flex;align-items:center;gap:10px;position:relative}\n.bp-need .t{font-size:15px;font-weight:600}.bp-need .s{font-size:13px;color:var(--tx2)}\n.bp-btn{height:32px;padding:0 14px;border-radius:16px;background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--ac-ink);font-size:13.5px;font-weight:600;display:grid;place-items:center;flex:none}\n.bp-sec{padding:14px 26px 6px;font-size:12.5px;font-weight:600;color:var(--tx3);position:relative}\n.bp-group{margin:0 14px;border-radius:20px;overflow:hidden;position:relative}\n.bp-row{padding:10px 14px;display:flex;flex-direction:column;gap:2px}\n.bp-row+.bp-row{border-top:1px solid var(--line)}\n.bp-row .a-rt{font-size:15px;font-weight:500}.bp-row .a-sub{font-size:13px;color:var(--tx2);padding-left:22px}.bp-row .a-time{font-size:12px;color:var(--tx3);white-space:nowrap}\n.bp-row .a-st{width:14px;display:grid;place-items:center;flex:none}.bp-row .a-pr{display:inline-flex;align-items:center;gap:3px;font-size:12px;color:var(--tx2);white-space:nowrap}\n.bp-row .rd{font-weight:400;color:var(--tx2)}\n.bp-tabs{position:absolute;left:16px;bottom:26px;height:62px;border-radius:31px;padding:5px;display:flex;gap:2px}\n.bp-tab{width:66px;height:52px;border-radius:26px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:10.5px;font-weight:600;color:var(--tx2);position:relative}\n.bp-tab .ic{width:22px;height:22px}\n.bp-tab.on{background:var(--bg4);color:var(--ac)}\n.bp-tab .udot{position:absolute;top:8px;right:17px}\n.bp-plus{position:absolute;right:16px;bottom:26px;width:62px;height:62px;border-radius:31px;display:grid;place-items:center;color:var(--tx)}\n.bp-top{position:absolute;left:12px;right:12px;top:54px;display:flex;align-items:center;gap:8px;z-index:2}\n.bp-title{height:40px;border-radius:20px;padding:0 14px;display:flex;flex-direction:column;justify-content:center;min-width:0}\n.bp-title .t{font-size:13.5px;font-weight:600;line-height:1.2}.bp-title .s{font-size:11px;color:var(--ac);line-height:1.2;display:flex;align-items:center;gap:5px}\n.bp-body{flex:1;min-height:0;overflow:hidden;padding:60px 16px 0;display:flex;flex-direction:column;gap:12px;position:relative}\n.bp-body .b-bub{font-size:15px}.bp-body .b-prose{font-size:15.5px}.bp-body .b-user{max-width:310px}\n.bp-body .b-call{align-items:flex-start;gap:10px;padding:10px 14px}.bp-body .a-ct{font-size:14.5px}.bp-body .a-cs{display:flex;align-items:center;gap:6px;font-size:12.5px;margin-top:3px}\n.bp-shelf{flex:none;display:flex;gap:6px;padding:8px 0 8px 14px;font-size:12.5px;overflow:hidden;position:relative;-webkit-mask:linear-gradient(90deg,#000 86%,transparent);mask:linear-gradient(90deg,#000 86%,transparent)}\n.bp-comp{flex:none;margin:0 12px 4px;border-radius:26px;display:flex;align-items:center;gap:8px;padding:7px 7px 7px 8px;font-size:15px;color:var(--tx3);position:relative}\n.bp-comp .bp-cb{width:36px;height:36px;background:var(--bg4)}\n";
M.bRow = (c, cls) =>
  `<div class="${cls} ${c.on ? 'on' : ''}"><div class="row"><span class="a-st">${M.st(c.s)}</span><span class="tr grow a-rt ${c.s === 'done' ? 'rd' : ''}">${c.t}</span><span class="a-time num">${c.time}</span></div><div class="row a-sub"><span class="tr grow">${c.sub}</span>${c.pr ? `<span class="a-pr">${ic('git-pull-request', 'xs')}${c.pr}</span>` : ''}</div></div>`;
M.bCall = (c, phone) =>
  phone
    ? `<div class="b-call"><div class="a-call-av">${av(c.to)}</div><div class="grow"><div class="a-ct">${c.t}</div><div class="a-cs"><span class="tr">${c.who.split(' · ')[0]} · ${c.cli}</span><span class="grow"></span>${c.state === 'ok' ? `<span class="ok row nw" style="gap:4px">${ic('check', 'xs')}${c.time}</span>` : `<span class="row nw" style="gap:5px"><span class="spin"></span>${c.time}</span>`}</div></div></div>`
    : `<div class="b-call"><div class="a-call-av">${av('m')}${ic('arrow-right', 'xs')}${av(c.to)}</div><div class="grow"><div class="a-ct tr">${c.t}</div><div class="a-cs tr">${c.who} — ${c.note}</div></div><span class="b-chip">${c.cli}</span><span class="b-state ${c.state === 'ok' ? 'ok' : ''} num">${c.state === 'ok' ? ic('check', 's') : '<span class="spin"></span>'}${c.time}</span></div>`;
M.deskB = (
  th,
) => `<div class="mk desk" data-dir="b" data-th="${th}" role="img" aria-label="Направление B, десктоп: открытый тред команды"><div class="b-bg"></div>
<span class="lights b-lights"><i></i><i></i><i></i></span>
<div class="b-rail b-glass">${M.nav.map(([i, , n], x) => `<div class="b-ni ${x === 0 ? 'on' : ''}">${ic(i)}${n ? '<span class="udot"></span>' : ''}</div>`).join('')}<span class="b-sep"></span><div class="b-ni">${ic('settings')}</div></div>
<div class="b-side b-glass"><div class="b-sh"><b class="grow">Chats</b><span class="b-ib">${ic('list-filter')}</span><span class="b-ib">${ic('square-pen')}</span></div>
<div class="b-search">${ic('search', 's')}<span class="grow">Search</span><span class="kbd">⌘K</span></div>
<div class="b-sec need">Needs you · 1</div>${M.chats.needs.map((c) => M.bRow(c, 'b-row')).join('')}
<div class="b-sec">Working · 2</div>${M.chats.working.map((c) => M.bRow(c, 'b-row')).join('')}
<div class="b-sec">Recent</div>${M.chats.recent.map((c) => M.bRow(c, 'b-row')).join('')}</div>
<div class="b-main">
<div class="b-top"><div class="b-tp b-glass"><span class="t tr">Checkout: retry failed payments</span><span class="b-st"><span class="spin"></span><span class="num">Running · 2h 14m</span></span></div><span class="grow"></span><div class="b-tp b-glass"><span class="mu num nw" style="font-size:12px">≈ $18.40</span><span class="avs" style="--avs-ring:transparent">${av('m')}${av('k')}${av('t')}</span>${ic('file-diff', 'mu')}${ic('globe', 'mu')}${ic('terminal', 'mu')}${ic('panel-right', 'mu')}</div></div>
<div class="b-col">
<div class="b-user"><div class="b-bub">${T.user}</div></div>
<div class="b-line">${ic('chevron-right', 's fa')}<span class="nw">Thought for 12s</span><span class="tr fa">— ${T.thought}</span></div>
<div class="b-line">${ic('chevron-right', 's fa')}<span class="tr">${T.tools}</span></div>
<div class="b-prose"><div class="b-who">${av('m')}<b>Mira</b><span>Manager</span></div>${T.prose}</div>
<div class="b-team b-glass"><div class="a-team-h">${ic('users-round', 's')}<span>Team activity</span><span class="fa" style="font-weight:400">3 calls · 2 running</span></div>${T.calls.map((c) => M.bCall(c)).join('')}</div>
<div class="b-live"><span class="spin"></span><span class="shim">${T.live}</span><span class="fa num">23s · ↑2.1M ↓24k</span></div>
</div>
<div class="b-dock"><div class="b-shelf"><span class="b-pill b-glass">${ic('folder-git-2', 's')}Atlas</span><span class="b-pill b-glass">${ic('git-pull-request', 's')}#482 <span class="ok">open</span></span><span class="grow"></span><span class="b-pill b-glass num">${ic('list-checks', 's')}2/6</span><span class="b-pill b-glass num">${ic('flag', 's')}Build 3/7</span><span class="b-pill b-glass num">${ic('target', 's')}5/8</span><span class="b-pill b-glass num">${ic('notebook-pen', 's')}12</span></div>
<div class="b-comp b-glass">${ic('paperclip', 'mu')}<span class="ph grow tr">Working — your message will queue…</span><span class="ring" style="--p:16"></span><span class="b-agent">${av('m')}Mira ${ic('chevron-down', 'xs fa')}</span><span class="b-stop">${ic('square', 'xs')}</span></div></div>
</div></div>`;
M.phoneListB = (
  th,
) => `<div class="mk phone bp" data-dir="b" data-th="${th}" role="img" aria-label="Направление B, телефон: список чатов"><div class="b-bg"></div><div style="position:relative">${M.statusBar}</div>
<div class="bp-h"><span class="ttl grow">Chats</span><span class="bp-cb b-glass">${ic('search', 'l')}</span><span class="bp-cb b-glass">${ic('ellipsis', 'l')}</span></div>
<div class="bp-need b-glass">${ic('message-circle-question', 'l acc')}<div class="grow"><div class="t tr">Fix the login redirect loop</div><div class="s tr">claude asks which fix to take · 6m</div></div><span class="bp-btn">Answer</span></div>
<div class="bp-sec">Working</div><div class="bp-group b-glass">${M.chats.working.map((c) => M.bRow({ ...c, on: false }, 'bp-row')).join('')}</div>
<div class="bp-sec">Recent</div><div class="bp-group b-glass">${M.chats.recent
  .slice(0, 4)
  .map((c) => M.bRow(c, 'bp-row'))
  .join('')}</div>
<div class="bp-tabs b-glass">${[
  ['message-square', 'Chats', 1],
  ['radio-tower', 'Command', 0],
  ['square-kanban', 'Tasks', 0],
  ['users-round', 'Teams', 0],
]
  .map(
    ([i, l, n], x) =>
      `<div class="bp-tab ${x === 0 ? 'on' : ''}">${ic(i)}<span>${l}</span>${n ? '<span class="udot"></span>' : ''}</div>`,
  )
  .join('')}</div>
<div class="bp-plus b-glass">${ic('square-pen', 'l')}</div>
<div style="position:absolute;left:0;right:0;bottom:0">${M.homeBar}</div></div>`;
M.phoneThreadB = (
  th,
) => `<div class="mk phone bp" data-dir="b" data-th="${th}" role="img" aria-label="Направление B, телефон: открытый тред"><div class="b-bg"></div><div style="position:relative">${M.statusBar}</div>
<div class="bp-top"><span class="bp-cb b-glass">${ic('chevron-left', 'l')}</span><div class="bp-title b-glass grow"><span class="t tr">Checkout: retry failed payments</span><span class="s"><span class="tr num">Running · 2h 14m · ≈ $18.40</span></span></div><span class="bp-cb b-glass"><span class="avs" style="--avs-ring:transparent">${av('m')}${av('t')}</span></span></div>
<div class="bp-body">
<div class="b-user"><div class="b-bub">${T.user}</div></div>
<div class="b-line">${ic('chevron-right', 's fa')}<span class="nw">Thought for 12s</span><span class="tr fa">— weighing where the key belongs</span></div>
<div class="b-line">${ic('chevron-right', 's fa')}<span class="tr">${T.tools}</span></div>
<div class="b-prose"><div class="b-who">${av('m')}<b>Mira</b><span>Manager</span></div>The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. I’m splitting the work between Kenji and Tess.</div>
<div class="b-team b-glass"><div class="a-team-h">${ic('users-round', 's')}<span>Team activity</span><span class="fa" style="font-weight:400">3 calls · 2 running</span></div>${T.calls.map((c) => M.bCall(c, true)).join('')}</div>
</div>
<div class="bp-shelf"><span class="b-pill b-glass">${ic('folder-git-2', 's')}Atlas</span><span class="b-pill b-glass">${ic('git-pull-request', 's')}#482 <span class="ok">open</span></span><span class="b-pill b-glass num">${ic('list-checks', 's')}2/6</span><span class="b-pill b-glass num">${ic('flag', 's')}Build 3/7</span><span class="b-pill b-glass num">${ic('target', 's')}5/8</span></div>
<div class="bp-comp b-glass"><span class="bp-cb">${ic('plus', 'l')}</span><span class="grow tr">Message queues while working…</span><span class="b-stop">${ic('square', 'xs')}</span></div>
<div style="position:relative">${M.homeBar}</div></div>`;
M.cssC =
  '\n.mk[data-dir=c]{--font:var(--sans)}\n.mk[data-dir=c][data-th=dark]{--bg0:#0f0f0e;--bg1:#0f0f0e;--bg2:#0f0f0e;--bg3:#1a1a18;--bg4:#222220;--line:rgba(255,255,255,.1);--tx:#eae8e1;--tx2:#9b988f;--tx3:#6e6c66;--ac:#d9a05b;--ac-ink:#1d170f;--ac-soft:rgba(217,160,91,.13);--ok:#a2b97f;--bad:#dd8a70;--bad-soft:rgba(221,138,112,.14)}\n.mk[data-dir=c][data-th=light]{--bg0:#f7f5ee;--bg1:#f7f5ee;--bg2:#f7f5ee;--bg3:#efece2;--bg4:#e7e3d8;--line:rgba(30,25,10,.13);--tx:#1b1a16;--tx2:#6b685f;--tx3:#9b978c;--ac:#94591a;--ac-ink:#fff;--ac-soft:rgba(148,89,26,.1);--ok:#55752c;--bad:#b4533a;--bad-soft:rgba(180,83,58,.1)}\n.mk[data-dir=c].desk{flex-direction:row}\n.c-side{width:244px;flex:none;display:flex;flex-direction:column;padding:0 10px 10px;border-right:1px solid var(--line)}\n.c-lights{height:38px;display:flex;align-items:center;padding-left:4px;flex:none}\n.c-word{font:600 20px/1 var(--serif);padding:6px 8px 12px;letter-spacing:-.01em}\n.c-nr{height:28px;display:flex;align-items:center;gap:9px;padding:0 8px;border-radius:5px;font-size:13px;color:var(--tx2)}\n.c-nr .ic{width:15px;height:15px;color:var(--tx3)}\n.c-nr.on{color:var(--tx);font-weight:500;background:var(--bg3)}.c-nr.on .ic{color:var(--ac)}\n.c-nr .cnt{font:500 11px var(--mono);color:var(--ac)}\n.c-lab{font:500 10.5px/1 var(--mono);color:var(--tx3);padding:16px 8px 6px;letter-spacing:.02em}\n.c-lab.need{color:var(--ac)}\n.c-cr{height:28px;display:flex;align-items:center;gap:9px;padding:0 8px;border-radius:5px;font-size:13px}\n.c-cr.on{background:var(--bg3)}\n.c-cr .g{width:14px;display:grid;place-items:center;flex:none}\n.c-cr .rd{color:var(--tx2)}\n.c-cr .tm{font:400 10.5px var(--mono);color:var(--tx3);white-space:nowrap}\n.c-main{flex:1;min-width:0;display:flex;flex-direction:column}\n.c-bar{height:44px;display:flex;align-items:center;gap:14px;padding:0 18px 0 64px;flex:none;color:var(--tx3)}\n.c-crumb{font:400 11.5px var(--mono);color:var(--tx3)}\n.c-grid{flex:1;min-height:0;display:flex;gap:56px;padding:6px 64px 0;overflow:hidden}\n.c-read{width:640px;flex:none;display:flex;flex-direction:column;min-height:0}\n.c-title{font:600 28px/1.2 var(--serif);letter-spacing:-.015em}\n.c-metaline{font:400 11.5px/1 var(--mono);color:var(--tx2);display:flex;align-items:center;gap:8px;margin-top:10px;padding-bottom:14px;border-bottom:1px solid var(--line)}\n.c-flow{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:13px;padding-top:16px}\n.c-by{font:500 10.5px/1 var(--mono);color:var(--tx3);margin-bottom:6px;display:flex;gap:8px}\n.c-you{border-left:2px solid var(--ac);padding-left:14px;font-size:14.5px;line-height:1.55}\n.c-tl{border-left:1px solid var(--line);margin-left:3px;padding-left:16px;display:flex;flex-direction:column;gap:9px}\n.c-te{position:relative;font-size:12.5px;color:var(--tx2);display:flex;gap:8px;align-items:baseline;min-width:0}\n.c-te::before{content:"";position:absolute;left:-19.5px;top:6px;width:6px;height:6px;border-radius:50%;background:var(--tx3);box-shadow:0 0 0 3px var(--bg0)}\n.c-te.run::before{background:var(--ac)}.c-te.done::before{background:var(--ok)}\n.c-te .t{color:var(--tx);font-weight:500;font-size:13px}\n.c-te .r{font:400 11px var(--mono);white-space:nowrap;margin-left:auto;padding-left:10px}\n.c-te2{font-size:12.5px;color:var(--tx2);margin-top:1px}\n.c-prose{font:400 16.5px/1.62 var(--serif)}\n.c-comp{flex:none;border-top:1px solid var(--line);padding:12px 0 16px;margin-top:10px}\n.c-comp .ph{font:italic 400 16px/1.4 var(--serif);color:var(--tx3);height:34px}\n.c-comp .bar{display:flex;align-items:center;gap:12px;font:400 11px var(--mono);color:var(--tx3)}\n.c-stopt{color:var(--bad);display:inline-flex;align-items:center;gap:6px;white-space:nowrap}\n.c-marg{width:224px;flex:none;padding-top:8px;display:flex;flex-direction:column;gap:18px}\n.c-mh{font:500 10.5px/1 var(--mono);color:var(--tx3);margin-bottom:8px;display:flex;justify-content:space-between}\n.c-mr{display:flex;align-items:center;gap:8px;font-size:12.5px;height:24px}\n.c-mr .s{font:400 10.5px var(--mono);color:var(--tx3);margin-left:auto;white-space:nowrap}\n.c-task{display:flex;align-items:center;gap:8px;font-size:12.5px;height:22px;color:var(--tx2)}\n.c-task.dn span{text-decoration:line-through;color:var(--tx3)}\n.c-task.cur{color:var(--tx)}\n.c-box{width:12px;height:12px;border-radius:50%;border:1.25px solid var(--tx3);flex:none;display:grid;place-items:center}\n.c-task.dn .c-box{border-color:var(--ok);background:var(--ok)}\n.c-task.cur .c-box{border-color:var(--ac);border-style:dashed}\n.c-seg{display:flex;gap:3px;margin-top:6px}.c-seg i{flex:1;height:3px;border-radius:2px;background:var(--bg4);display:block}.c-seg i.d{background:var(--ok)}.c-seg i.c{background:var(--ac)}\n/* C phone */\n.cp-drawer{position:absolute;left:0;top:0;bottom:0;width:324px;background:var(--bg0);border-right:1px solid var(--line);box-shadow:20px 0 60px rgba(0,0,0,.35);display:flex;flex-direction:column;padding:0 12px;z-index:2}\n.cp-dim{position:absolute;inset:0;background:rgba(0,0,0,.45);z-index:1}\n.cp-drawer .c-nr,.cp-drawer .c-cr{height:38px;font-size:15px;border-radius:8px}\n.cp-drawer .c-nr .ic{width:18px;height:18px}\n.cp-drawer .c-word{font-size:24px;padding:4px 8px 12px}\n.cp-drawer .c-lab{font-size:11px;padding-top:16px}\n.cp-two{display:grid;grid-template-columns:1fr 1fr;gap:0 4px}\n.cp-bar{height:48px;display:flex;align-items:center;gap:12px;padding:0 14px;flex:none}\n.cp-pad{padding:4px 20px 0;display:flex;flex-direction:column;flex:1;min-height:0}\n.cp-pad .c-title{font-size:25px}\n.cp-sum{font:400 11.5px/1 var(--mono);color:var(--tx2);display:flex;align-items:center;gap:8px;padding:12px 0;border-bottom:1px solid var(--line)}\n.cp-pad .c-prose{font-size:17px}.cp-pad .c-you{font-size:15.5px}.cp-pad .c-te{font-size:13.5px}.cp-pad .c-te .t{font-size:14px}\n.cp-pad .c-comp .ph{height:30px}\n';
M.cRow = (c) =>
  `<div class="c-cr ${c.on ? 'on' : ''}"><span class="g">${M.st(c.s)}</span><span class="tr grow ${c.s === 'done' ? 'rd' : ''}">${c.t}</span><span class="tm num">${c.time}</span></div>`;
M.cSide = (extra = '') => `
<div class="c-word">Geniro</div>
<div class="c-nr">${ic('square-pen')}<span class="grow">New chat</span><span class="kbd">⌘N</span></div>
<div class="c-nr">${ic('search')}<span class="grow">Search</span><span class="kbd">⌘K</span></div>
${extra}
<div class="c-lab need">NEEDS YOU · 1</div>${M.chats.needs.map(M.cRow).join('')}
<div class="c-lab">WORKING · 2</div>${M.chats.working.map(M.cRow).join('')}
<div class="c-lab">RECENT</div>${M.chats.recent.map(M.cRow).join('')}`;
M.cFlow = (phone) => `
<div><div class="c-by"><span>YOU</span><span>15:03</span></div><div class="c-you">${T.user}</div></div>
<div class="c-tl"><div class="c-te"><span class="nw">Thought for 12s</span>${phone ? '' : `<span class="tr fa">— ${T.thought}</span>`}</div><div class="c-te"><span class="tr">${T.tools}</span></div></div>
<div><div class="c-by"><span>MIRA · MANAGER</span></div><div class="c-prose">${phone ? 'The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. I’m splitting the work between Kenji and Tess.' : T.prose}</div></div>
<div class="c-tl">${T.calls.map((c) => `<div><div class="c-te ${c.state === 'ok' ? 'done' : 'run'}"><span class="nw fa">→ ${c.who.split(' · ')[0]}</span><span class="t tr">${c.t}</span><span class="r num ${c.state === 'ok' ? 'ok' : 'acc'}">${c.state === 'ok' ? '✓ ' : ''}${c.time}</span></div>${phone ? '' : `<div class="c-te2 tr">${c.cli} — ${c.note}</div>`}</div>`).join('')}
<div class="c-te run"><span class="shim">${T.live}</span><span class="r num fa">23s</span></div></div>`;
M.deskC = (
  th,
) => `<div class="mk desk" data-dir="c" data-th="${th}" role="img" aria-label="Направление C, десктоп: открытый тред команды">
<div class="c-side"><div class="c-lights"><span class="lights"><i></i><i></i><i></i></span></div>${M.cSide(`<div style="height:10px"></div>${M.nav.map(([i, l, n], x) => `<div class="c-nr ${x === 0 ? 'on' : ''}">${ic(i)}<span class="grow">${l === 'Command' ? 'Command center' : l}</span>${n ? `<span class="cnt">${n}</span>` : ''}</div>`).join('')}`)}<span class="grow"></span><div class="c-nr">${ic('settings')}<span>Settings</span></div></div>
<div class="c-main"><div class="c-bar"><span class="c-crumb grow">Atlas &nbsp;/&nbsp; Dev Team</span>${ic('file-diff')}${ic('globe')}${ic('terminal')}${ic('panel-right')}</div>
<div class="c-grid"><div class="c-read">
<div class="c-title">Checkout: retry failed payments</div>
<div class="c-metaline"><span class="spin"></span><span class="acc">running</span><span>·</span><span class="num">2h 14m</span><span>·</span><span class="num">≈ $18.40</span><span>·</span><span>PR #482 open</span></div>
<div class="c-flow">${M.cFlow(false)}</div>
<div class="c-comp"><div class="ph">Reply — it queues while the team works</div><div class="bar">${ic('paperclip', 's')}<span>to Mira · Manager</span><span class="num">156k / 1M</span><span class="grow"></span><span class="c-stopt">${ic('square', 'xs')}stop</span></div></div>
</div>
<div class="c-marg">
<div><div class="c-mh"><span>TEAM</span><span>3</span></div><div class="c-mr">${av('m')}<span>Mira</span><span class="s">compacting</span></div><div class="c-mr">${av('t')}<span>Tess</span><span class="s">tests · 48s</span></div><div class="c-mr">${av('k')}<span>Kenji</span><span class="s">reading · 16s</span></div></div>
<div><div class="c-mh"><span>TASKS</span><span class="num">2/6</span></div>
<div class="c-task dn"><i class="c-box"></i><span class="tr">Find the cause</span></div><div class="c-task dn"><i class="c-box"></i><span class="tr">Fix key derivation</span></div><div class="c-task cur"><i class="c-box"></i><span class="tr">Regression test</span></div><div class="c-task"><i class="c-box"></i><span class="tr">Review the migration</span></div><div class="c-task"><i class="c-box"></i><span class="tr">Run the full check</span></div><div class="c-task"><i class="c-box"></i><span class="tr">Open the pull request</span></div></div>
<div><div class="c-mh"><span>STAGE</span><span class="num">3/7</span></div><div style="font-size:12.5px">Build</div><div class="c-seg"><i class="d"></i><i class="d"></i><i class="c"></i><i></i><i></i><i></i><i></i></div></div>
<div><div class="c-mh"><span>GOALS</span><span class="num">5/8</span></div><div class="c-mh" style="margin-top:14px"><span>NOTES</span><span class="num">12</span></div></div>
</div></div></div></div>`;
M.phoneListC = (
  th,
) => `<div class="mk phone" data-dir="c" data-th="${th}" role="img" aria-label="Направление C, телефон: выдвижное меню с разделами и чатами">${M.statusBar}
<div class="cp-bar">${ic('menu', 'l')}</div><div class="cp-pad"><div class="c-title">Checkout: retry failed payments</div></div>
<div class="cp-dim"></div>
<div class="cp-drawer">${M.statusBar.replace('class="sb"', 'class="sb" style="padding:0 8px 8px 18px"').replace(/<span class="row">.*?<\/span><\/div>/, '</div>')}
<div class="c-word">Geniro</div>
<div class="c-nr">${ic('square-pen')}<span class="grow">New chat</span></div><div class="c-nr">${ic('search')}<span class="grow">Search</span></div>
<div style="height:8px"></div>
<div class="cp-two">${[...M.nav.slice(1), ['settings', 'Settings', 0]].map(([i, l]) => `<div class="c-nr">${ic(i)}<span class="tr">${l}</span></div>`).join('')}</div>
<div class="c-lab need">NEEDS YOU · 1</div>${M.chats.needs.map(M.cRow).join('')}
<div class="c-lab">WORKING · 2</div>${M.chats.working.map(M.cRow).join('')}
<div class="c-lab">RECENT</div>${M.chats.recent.slice(0, 4).map(M.cRow).join('')}
</div></div>`;
M.phoneThreadC = (
  th,
) => `<div class="mk phone" data-dir="c" data-th="${th}" role="img" aria-label="Направление C, телефон: открытый тред">${M.statusBar}
<div class="cp-bar">${ic('menu', 'l')}<span class="c-crumb grow tr">Atlas / Dev Team</span>${ic('ellipsis', 'l')}</div>
<div class="cp-pad"><div class="c-title">Checkout: retry failed payments</div>
<div class="cp-sum"><span class="spin"></span><span class="acc">running</span><span>·</span><span class="num nw">2h 14m</span><span>·</span><span class="num nw">≈ $18.40</span></div>
<div class="cp-sum" style="padding:10px 0">${ic('users-round', 's')}<span class="num nw">3</span><span>·</span><span class="num nw">tasks 2/6</span><span>·</span><span class="nw">Build 3/7</span><span>·</span><span class="nw">#482</span><span class="grow"></span>${ic('chevron-down', 's')}</div>
<div class="c-flow">${M.cFlow(true)}</div>
<div class="c-comp"><div class="ph">Reply — it queues</div><div class="bar">${ic('paperclip', 's')}<span>to Mira</span><span class="grow"></span><span class="c-stopt">${ic('square', 'xs')}stop</span></div></div>
</div>${M.homeBar}</div>`;
M.cssPage =
  '\n:root{--pg-fg:var(--geniro-fg,#1c1b19);--pg-mu:var(--geniro-muted,#6b675e);--pg-bd:var(--geniro-border,#d9d6cc);--pg-sf:var(--geniro-surface,#fff);--pg-sub:var(--geniro-subtle,#f1efe8);--pg-pr:var(--geniro-primary,#a66a22);--pg-prfg:var(--geniro-primary-fg,#fff)}\n.pg{font-family:var(--geniro-font,ui-sans-serif,system-ui,-apple-system,sans-serif);max-width:1320px;margin:0 auto;container-type:inline-size;color:var(--pg-fg);font-size:15px;line-height:1.55}\n.pg h1{font-size:24px;line-height:1.25;margin:0 0 6px;letter-spacing:-.01em}\n.pg h2{font-size:18px;line-height:1.3;margin:0 0 4px}\n.pg h3{font-size:14px;margin:0 0 6px}\n.pg p{margin:0}\n.pg .lead{color:var(--pg-mu);max-width:74ch}\n.pg section{margin-top:40px}\n.pg .eyebrow{font-size:12.5px;color:var(--pg-mu);margin-bottom:4px}\n.bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin:22px 0 14px}\n.seg{display:inline-flex;border:1px solid var(--pg-bd);border-radius:10px;padding:3px;gap:2px;background:var(--pg-sub);max-width:100%;flex-wrap:wrap}\n.seg button{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 13px;border-radius:7px;font-size:13.5px;font-weight:500;color:var(--pg-mu);white-space:nowrap}\n.seg button:hover{color:var(--pg-fg)}\n.seg button[aria-pressed=true]{background:var(--pg-sf);color:var(--pg-fg);box-shadow:0 0 0 1px var(--pg-bd)}\n.seg button:focus-visible{outline:2px solid var(--pg-pr);outline-offset:1px}\n.fit{width:100%;overflow:hidden;position:relative}\n.fit>div{transform-origin:0 0;position:absolute;left:0;top:0}\n.frame-cap{font-size:12.5px;color:var(--pg-mu);margin:8px 0 0}\n.under{display:grid;grid-template-columns:minmax(0,300px) minmax(0,300px) minmax(0,1fr);gap:28px;margin-top:28px;align-items:start}\n.under figure{margin:0}\n.why h3{margin-top:0}\n.why ul{margin:0 0 14px;padding-left:18px}\n.why li{margin:4px 0}\n.why .k{font-size:12.5px;color:var(--pg-mu);margin:12px 0 2px}\n@container (max-width:900px){.under{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.under .why{grid-column:1/-1}}\n@container (max-width:480px){.under{grid-template-columns:minmax(0,1fr)}.under figure{max-width:390px}}\n.mk.desk::after,.mk.phone::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1.5px rgba(128,128,128,.32);pointer-events:none;z-index:5}\n.before{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:28px;align-items:start}\n@container (max-width:860px){.before{grid-template-columns:minmax(0,1fr)}}\n.shots{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1fr);gap:12px;align-items:start}\n.shots figure{margin:0}\n.shots img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}\n.shots figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}\n.find{margin:0;padding-left:20px}\n.find li{margin:0 0 9px}\n.find b{font-weight:600}\n.q{border:0;padding:0;margin:0 0 22px;min-width:0}\n.q legend{font-weight:600;padding:0;margin-bottom:6px}\n.opt{display:flex;gap:10px;align-items:flex-start;padding:6px 0;cursor:pointer}\n.opt input{margin-top:4px;flex:none}\n.opt .d{color:var(--pg-mu);font-size:13.5px;display:block}\n.rec{display:inline-block;font-size:11.5px;font-weight:600;color:var(--geniro-success,#55752c);border:1px solid currentColor;border-radius:9px;padding:0 7px;line-height:17px;margin-left:6px;white-space:nowrap;vertical-align:1px}\n.qs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 40px}\n@container (max-width:760px){.qs{grid-template-columns:minmax(0,1fr)}}\n.pg textarea{width:100%;box-sizing:border-box;min-height:84px;font:inherit}\n.tour{margin:10px 0 0;padding:0;list-style:none;columns:2;column-gap:40px}\n@container (max-width:760px){.tour{columns:1}}\n.tour li{break-inside:avoid;display:flex;gap:12px;padding:7px 0;border-top:1px solid var(--pg-bd)}\n.tour .n{font-variant-numeric:tabular-nums;color:var(--pg-mu);width:20px;flex:none;text-align:right}\n.tour .d{color:var(--pg-mu);font-size:13.5px;display:block}\n.tour li.now .n,.tour li.now b{color:var(--pg-pr)}\n';
M.why = {
  'a': '<h3>A · Calm — спокойный плотный инструмент</h3>\n<p>Структуру держит тон поверхностей, а не рамки. Плотность рабочего инструмента: Linear, Codex, Zed.</p>\n<div class="k">Что меняется</div>\n<ul><li>Навигация — узкая колонка 64px с подписями вместо 183px; место уходит контенту.</li><li>Список чатов — 2 строки вместо 4, группы Needs you / Working / Recent. «completed» больше не горит зелёным в каждой строке.</li><li>Один заголовок треда; справа 4 главных действия и панель вместо полосы из 10 иконок.</li><li>Вызовы агентов — один блок Team activity со строками, а не отдельные карточки в рамках.</li><li>Телефон: 5 вкладок с подписями; в открытом треде нижней панели нет.</li></ul>\n<div class="k">Цена и риск</div>\n<ul><li>Самая дешёвая: та же тёплая палитра и токены, меняются сетка, плотность и компоненты.</li><li>Шрифт Inter придётся положить в сборку (сейчас системный).</li><li>13px интерфейса — мельче, чем сейчас (15px); контраст второстепенного текста проверяется отдельно.</li></ul>',
  'b': '<h3>B · Glass — парящее стекло</h3>\n<p>Язык macOS 26 и iOS 26: панели и композер парят над контентом, размытие, большие радиусы.</p>\n<div class="k">Что меняется</div>\n<ul><li>Навигация — стеклянная капсула с иконками; список чатов — парящая панель.</li><li>Заголовок треда и действия — две «таблетки» над транскриптом; композер — капсула.</li><li>Телефон: плавающая панель из 4 вкладок и отдельная кнопка нового чата; Projects, Knowledge, Stats и Settings уходят в меню «⋯».</li></ul>\n<div class="k">Цена и риск</div>\n<ul><li>Самая дорогая. Размытие стоит GPU на длинных транскриптах в Electron.</li><li>Правило дизайн-системы сейчас запрещает открывать меню из-под backdrop-filter — выпадающие панели съезжают. Примитивы меню и поповеров придётся переписать.</li><li>Контраст текста на стекле держится вручную в обеих темах; иконки навигации без подписей.</li><li>Самое модное сегодня — и стареет быстрее остальных.</li></ul>',
  'c': '<h3>C · Editorial — чтение прежде всего</h3>\n<p>Тред как документ: заголовок, serif для текста агента, активность — тонкая лента слева. Ближе к Claude и Notion.</p>\n<div class="k">Что меняется</div>\n<ul><li>Один сайдбар: разделы сверху, чаты ниже — две колонки вместо трёх.</li><li>Сводка треда (команда, задачи, стадия, цели) — на полях справа, а не чипами над композером.</li><li>Вызовы агентов — строки ленты с отметкой состояния.</li><li>Телефон: выдвижное меню с разделами и чатами, нижней панели нет вовсе.</li></ul>\n<div class="k">Цена и риск</div>\n<ul><li>Средняя: два шрифта в сборке, транскрипт и карточки рисуются заново.</li><li>Плотность ниже — хуже для тредов с десятками вызовов и для доски задач.</li><li>Serif в инструменте разработчика — на любителя; моноширинные подписи заглавными мельче остального текста.</li></ul>',
};
M.stage = (d, th) => `<div data-stage="${d}"${d === 'a' ? '' : ' hidden'}>
<div class="fit" data-w="1280" data-h="800" style="max-width:1280px;aspect-ratio:1280/800"><div>${M['desk' + d.toUpperCase()](th)}</div></div>
<p class="frame-cap">Десктоп, окно 1280 × 800. Данные синтетические.</p>
<div class="under">
<figure><div class="fit" data-w="390" data-h="844" style="max-width:390px;aspect-ratio:390/844"><div>${M['phoneList' + d.toUpperCase()](th)}</div></div><figcaption class="frame-cap">Телефон · ${d === 'c' ? 'меню с разделами и чатами' : 'список чатов'}</figcaption></figure>
<figure><div class="fit" data-w="390" data-h="844" style="max-width:390px;aspect-ratio:390/844"><div>${M['phoneThread' + d.toUpperCase()](th)}</div></div><figcaption class="frame-cap">Телефон · открытый тред</figcaption></figure>
<div class="why">${M.why[d]}</div>
</div></div>`;
M.script =
  "(function(){\nvar userTheme=false;\nfunction fitAll(){document.querySelectorAll('.fit').forEach(function(f){var w=+f.dataset.w,h=+f.dataset.h,cw=f.clientWidth;if(!cw)return;var s=Math.min(1,cw/w);f.firstElementChild.style.transform='scale('+s+')';f.style.height=Math.round(h*s)+'px';f.style.aspectRatio='auto';});}\nfunction setDir(d){document.querySelectorAll('[data-stage]').forEach(function(s){s.hidden=s.dataset.stage!==d;});document.querySelectorAll('[data-setdir]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.setdir===d));});fitAll();}\nfunction setTheme(t){document.querySelectorAll('.mk').forEach(function(m){m.dataset.th=t;});document.querySelectorAll('[data-setth]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.setth===t));});}\nfunction hostDark(){try{if(window.geniro&&geniro.theme)return !!geniro.theme().dark;}catch(e){}return window.matchMedia('(prefers-color-scheme: dark)').matches;}\ndocument.addEventListener('click',function(e){var b=e.target.closest('[data-setdir]');if(b)setDir(b.dataset.setdir);var t=e.target.closest('[data-setth]');if(t){userTheme=true;setTheme(t.dataset.setth);}});\nwindow.addEventListener('geniro:theme',function(){if(!userTheme)setTheme(hostDark()?'dark':'light');});\nwindow.addEventListener('resize',fitAll);\nif(window.ResizeObserver){var ro=new ResizeObserver(fitAll);document.querySelectorAll('.fit').forEach(function(f){ro.observe(f);});}\nif(window.lucide&&lucide.createIcons)lucide.createIcons();\nsetTheme(hostDark()?'dark':'light');setDir('a');\n})();";
M.tour = [
  [
    'Направление и оболочка',
    'Навигация, цвет, шрифт, плотность. Этот шаг.',
    true,
  ],
  [
    'Chats — список и новый чат',
    'Строки, группы, фильтры, поиск, архив, композер нового чата.',
  ],
  ['Chats — тред', 'Шапка, транскрипт, статусы, полка, композер, очередь.'],
  [
    'Chats — карточки',
    'Вопрос, одобрение, план, задачи, вызовы, ошибки, артефакты, галерея, графики.',
  ],
  [
    'Chats — панели и окна',
    'Агенты, контекст, таймлайн, изменения и ревью, браузер, терминал, поиск.',
  ],
  ['Command center', 'Холст тредов, менеджер, «Needs you», таймлайн.'],
  ['Teams', 'Библиотека, редактор команды, участник, стадии, версии.'],
  ['Tasks', 'Доска, карточка, новая задача, автопилот.'],
  ['Projects', 'Галерея и страница проекта.'],
  ['Knowledge', 'Список и документ.'],
  ['Stats', 'Показатели, графики, разрезы.'],
  ['Settings', '11 разделов: от General до What’s new.'],
  ['Служебные экраны', 'Онбординг, обновления, уведомления, предупреждения.'],
  [
    'Дизайн-система и спецификация',
    'Токены, кнопки, поля, меню, диалоги — и итоговый документ.',
  ],
];
M.page0 = (th = 'dark') =>
  p0src(th)
    .replace(
      'От него зависит, как будут выглядеть все следующие экраны.</p>',
      'От него зависит, как будут выглядеть все следующие экраны. Десктопный макет удобнее смотреть, открыв страницу на весь экран.</p>',
    )
    .replace(
      'Ответы сохраняются сами. Когда закончите — напишите в чат «дальше» или нажмите кнопку под сообщением.',
      'Моя рекомендация — A: дешевле всего в реализации и лучше держит плотные треды с десятками вызовов; из C стоит взять сводку на полях для широких окон. Ответы сохраняются сами — когда закончите, нажмите кнопку «Выбор сделан» в чате или напишите «дальше».',
    );
