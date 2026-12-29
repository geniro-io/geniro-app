const L = require('./lib.cjs');
const A = require('./step11-a.cjs');
const { M, ic, btn, phoneTabs } = L;
const { blk, sel, st, ta, tag, ib, agent } = A;
module.exports = (CUR) => {
  const LOGO = CUR + '/logo.png';
  const logo = (cls) =>
    '<img class="s12-logo ' +
    (cls || '') +
    '" src="' +
    LOGO +
    '" alt="Geniro">';
  const attrs = (pal, th, label) =>
    ' data-dir="a" data-pal="' +
    pal +
    '" data-th="' +
    th +
    '" role="img" aria-label="' +
    label +
    '"';
  const lights = '<span class="lights"><i></i><i></i><i></i></span>';
  const win = (pal, th, label, inner) =>
    '<div class="mk desk"' +
    attrs(pal, th, label) +
    '><div class="a-tb">' +
    lights +
    '</div>' +
    inner +
    '</div>';
  const appWin = (pal, th, label, railIcon, inner, o) => {
    o = o || {};
    let h = L.desk(pal, th, label, railIcon, inner);
    if (o.upd)
      h = h.replace('<div class="a-tbr">', () => '<div class="a-tbr">' + o.upd);
    if (o.strip)
      h = h.replace(
        '<div class="a-body">',
        () => o.strip + '<div class="a-body">',
      );
    if (o.over) h = h.slice(0, h.lastIndexOf('</div>')) + o.over + '</div>';
    return h;
  };
  const tabWin = (pal, th, label, inner) =>
    '<div class="mk tab"' +
    attrs(pal, th, label) +
    '><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">' +
    ic('wifi', 's') +
    ic('battery-full') +
    '</span></div>' +
    inner +
    '</div>';

  const startup = (t, d, x, det) =>
    '<div class="s12-st">' +
    logo() +
    '<div class="s12-prog' +
    (det ? ' det' : '') +
    '"><i' +
    (det ? ' style="width:' + det + '%"' : '') +
    '></i></div><div class="t">' +
    t +
    '</div><div class="d">' +
    d +
    '</div><div class="x">' +
    (x || '') +
    '</div></div>';
  const startFail = (reason) =>
    '<div class="s12-st">' +
    logo() +
    '<div class="t" style="margin-top:28px"><span class="s12-cb">' +
    ic('plug-zap', 's') +
    '</span>The local engine didn’t start</div><div class="d" style="line-height:1.5">Everything in Geniro runs through it, so nothing can load until it does.</div><div class="s12-reason">' +
    reason +
    '</div><div class="row" style="margin-top:16px;justify-content:center">' +
    btn('Retry', 'p', 'refresh-cw') +
    btn('Copy details', 'g', 'copy') +
    '</div></div>';
  const errB =
    '<div class="s12-eb"><b>Something went wrong.</b><pre>TypeError: Cannot read properties of undefined (reading "items")\n    at ThreadView (thread-view.tsx:214:31)\n    at renderWithHooks (react-dom.js:5529:18)</pre><div class="row" style="justify-content:center">' +
    btn('Reload', 'p', 'refresh-cw') +
    btn('Copy details', 'g', 'copy') +
    '</div></div>';

  const STEPS = [
    ['How it works', 'A quick introduction'],
    ['Agents', 'Connect a coding agent'],
    ['Profiles', 'Optional · separate setups'],
    ['First launch', 'Choose where to begin'],
  ];
  const onLeft = (cur) =>
    '<div class="s12-ol"><div class="s12-olh">' +
    logo('sm') +
    '<div class="s">A little setup. A lot you can build.</div></div>' +
    STEPS.map(
      (s, i) =>
        '<div class="s12-step ' +
        (i === cur ? 'on' : i < cur ? 'done' : '') +
        '"><span class="s12-num">' +
        (i < cur ? ic('check', 'xs') : i + 1) +
        '</span><div><div class="t">' +
        s[0] +
        '</div><div class="s">' +
        s[1] +
        '</div></div></div>',
    ).join('') +
    '<span class="grow"></span><div class="s12-oln">' +
    ic('shield-check', 's') +
    '<div><b>On your computer.<br>In your control.</b>Nothing starts working until you send a task.</div></div></div>';
  const onHead = (cur) =>
    '<div class="pg-hd"><div><span class="crumb">Step ' +
    (cur + 1) +
    ' of 4</span><span class="s12-seg4">' +
    STEPS.map((_, i) => '<i class="' + (i <= cur ? 'on' : '') + '"></i>').join(
      '',
    ) +
    '</span><span class="saved">' +
    STEPS[cur][0] +
    '</span><span class="grow"></span>' +
    btn('Close guide', 'g') +
    '</div></div>';
  const onFoot = (left, right) =>
    '<div class="s12-of"><div>' +
    left +
    '<span class="grow"></span>' +
    right +
    '</div></div>';
  const back = (off) => btn('Back', 'g', 'chevron-left', off ? 'off' : '');
  const cont = (label, off) =>
    '<span class="btn p ' +
    (off ? 'off' : '') +
    '">' +
    (label || 'Continue') +
    ic('arrow-right', 's') +
    '</span>';
  const onb = (cur, body, foot) =>
    '<div class="s12-on">' +
    onLeft(cur) +
    '<div class="s12-om">' +
    onHead(cur) +
    '<div class="s12-oc"><div class="s12-ocol">' +
    body +
    '</div></div>' +
    foot +
    '</div></div>';
  const head = (h, l) =>
    '<div class="s12-h">' + h + '</div><div class="s12-l">' + l + '</div>';
  const mem = (k, letter, name, role) =>
    '<div class="mrow"><span class="av ak-' +
    k +
    '">' +
    letter +
    '</span><span class="nm">' +
    name +
    '</span><span class="rl">' +
    role +
    '</span></div>';
  const tri = (icon, t, d) =>
    '<div><b>' + ic(icon, 's') + t + '</b><p>' + d + '</p></div>';
  const body1 =
    head(
      'Your agents. One place to build.',
      'Chat with a coding agent, or bring several agents together into a team. Let’s get you ready.',
    ) +
    '<div class="blk s11-b"><div class="s12-ex"><div class="row"><span class="c">One task. A few clear roles.</span><span class="grow"></span>' +
    tag('Example team') +
    '</div><div class="d">Start with one agent. Add a team whenever it helps.</div></div>' +
    mem('k', 'P', 'Planner', 'Break down the task') +
    mem('m', 'B', 'Builder', 'Make the changes') +
    mem('t', 'R', 'Reviewer', 'Check the result') +
    '</div>' +
    '<div class="s12-tri">' +
    tri(
      'message-square',
      'Agent',
      'Your coding assistant, run through its CLI on your computer.',
    ) +
    tri(
      'sliders-horizontal',
      'Profile',
      'An agent’s account, instructions and tools, kept apart.',
    ) +
    tri(
      'users-round',
      'Team',
      'Agents with clear roles that hand work to each other.',
    ) +
    '</div>';
  const recheck =
    '<div class="s12-note"><span class="grow">Installed one just now? Geniro finds it on its own.</span>' +
    btn('Re-check', 'g', 'refresh-cw') +
    '</div>';
  const head2 = head(
    'Connect your agents',
    'Use the coding agents you already know. Connect one to get started, or add more later.',
  );
  const body2 =
    head2 +
    blk([
      agent('bot', 'claude', '2.1.332 (Claude Code)', st('ok', 'Ready')),
      agent(
        'square-terminal',
        'cursor',
        '2026.11.22-e9042b2',
        st('att', 'Not signed in'),
        { att: true, act: btn('Sign in', 's') },
      ),
      agent('code', 'codex', '', st('bad', 'Not installed'), {
        act: btn('Install', 's'),
      }),
    ]) +
    recheck;
  const body2none =
    head2 +
    blk([
      agent('bot', 'claude', '', st('bad', 'Not installed'), {
        act: btn('Install', 's'),
      }),
      agent('square-terminal', 'cursor', '', st('', 'Installing…'), {
        act: btn('Install', 's', '', 'off'),
      }),
      agent('code', 'codex', 'codex-cli 0.172.0', st('att', 'Not signed in'), {
        att: true,
        act: btn('Sign in', 's'),
      }),
    ]) +
    recheck;
  const prow = (icon, name, sub, right) =>
    '<div class="s11-ag"><span class="s11-ai">' +
    ic(icon, 's') +
    '</span><span class="nm">' +
    name +
    '</span><span class="ver">' +
    sub +
    '</span><span class="r">' +
    right +
    '</span></div>';
  const body3 =
    head(
      'A setup for every side of your work',
      'Use each agent’s default setup, or add profiles to keep accounts, instructions, and tools separate.',
    ) +
    blk([
      prow(
        'bot',
        'claude',
        'Default setup + 1 profile',
        btn('Add profile', 's', 'plus'),
      ),
      prow(
        'square-terminal',
        'cursor',
        'Default setup',
        btn('Add profile', 's', 'plus'),
      ),
      prow('code', 'codex', 'Profiles aren’t available for this agent', ''),
    ]) +
    '<div class="s12-note">' +
    ic('info', 's') +
    'Using one account per agent? Skip this step — profiles live in Settings → Agents too.</div>';
  const body3check = blk([
    prow(
      'bot',
      'claude',
      'Checking profile support…',
      '<span class="s11-sk" style="width:86px;height:28px;border-radius:7px"></span>',
    ),
  ]);
  const opt = (on, icon, t, d, sub) =>
    '<div class="s12-opt ' +
    (on ? 'on' : '') +
    '"><span class="s12-oi">' +
    ic(icon, 's') +
    '</span><div class="s12-ob"><div class="t">' +
    t +
    '</div><div class="d">' +
    d +
    '</div>' +
    (sub || '') +
    '</div><span class="rad ' +
    (on ? 'on' : '') +
    '"></span></div>';
  const agentPick =
    '<div style="margin-top:12px"><div class="fl">Agent</div>' +
    sel('claude', 200) +
    '<div class="s11-foot" style="margin-top:6px">You can switch agents any time.</div></div>';
  const sr = (on, t, d) =>
    '<div class="s12-sr ' +
    (on ? 'on' : '') +
    '"><span class="rad ' +
    (on ? 'on' : '') +
    '" style="margin-top:3px"></span><div><div class="t">' +
    t +
    '</div><div class="d">' +
    d +
    '</div></div></div>';
  const teamWays = (pick) =>
    '<div class="s12-sub">' +
    sr(
      pick === 0,
      'Build with AI',
      'Describe the team. An agent helps you assemble it.',
    ) +
    sr(
      pick === 1,
      'Start with an example',
      'Planner, Builder, Reviewer. Edit each role to fit your work.',
    ) +
    sr(pick === 2, 'Start empty', 'Add the members yourself.') +
    sr(pick === 3, 'Import YAML', 'Bring an existing team in.') +
    '</div>';
  const teamSub =
    teamWays(0) +
    '<div style="margin-top:12px"><div class="fl">What should your team do?<span class="h">optional</span></div>' +
    ta(
      'For example: plan a feature, implement it, then review the changes.',
      2,
      true,
    ) +
    '<div class="s11-foot" style="margin-top:6px">Your description opens as a draft in the team’s AI chat. Review it and send when you’re ready.</div></div>' +
    agentPick;
  const head4 = head(
    'What would you like to do first?',
    'Start small with a chat, assemble a team, or take a look around. Nothing runs until you send a task.',
  );
  const opts4 = (pick, teamBody) =>
    blk([
      opt(
        pick === 0,
        'message-square',
        'Start a chat',
        'Give one agent a task and watch it work.',
        pick === 0 ? agentPick : '',
      ),
      opt(
        pick === 1,
        'users-round',
        'Create a team',
        'Bring several agents together, each with a role.',
        pick === 1 ? teamBody || teamSub : '',
      ),
      opt(
        pick === 2,
        'compass',
        'Explore Geniro',
        'Look around first and set things up later.',
        '',
      ),
    ]);
  const onbErr = (m) =>
    '<div class="s12-ban">' +
    ic('circle-alert', 's') +
    '<span class="m">' +
    m +
    '</span></div>';

  const pair = (o) => {
    o = o || {};
    return (
      '<div class="s12-pair">' +
      logo('sm') +
      '<div class="s12-ph">Pair this device</div><div class="s12-pp">Enter the 6-digit code shown in Geniro’s Settings on your Mac.</div><div><div class="fl">Pairing code</div><div class="s12-code' +
      (o.err ? ' err' : o.foc ? ' foc' : '') +
      (o.val ? '' : ' ph') +
      '">' +
      (o.val || '••••••') +
      '</div><div class="s12-perr">' +
      (o.err || '') +
      '</div></div><span class="btn p w ' +
      (o.off ? 'off' : '') +
      '" style="flex:none">' +
      (o.busy ? ic('loader-circle', 's') + 'Pairing…' : 'Pair this device') +
      '</span></div>'
    );
  };

  const need =
    '<span class="a-need">' +
    ic('message-circle-question', 's') +
    '3 need you <span class="kbd">⌘J</span></span>';
  const upd = {
    install:
      '<span class="s12-upd">' +
      ic('arrow-down-to-line', 'xs') +
      'Update 1.351.0</span>',
    readout:
      '<span class="s12-upd q">' +
      ic('arrow-down-to-line', 'xs') +
      '1.351.0 available</span>',
    progress:
      '<span class="s12-upd">' +
      ic('arrow-down-to-line', 'xs') +
      'Updating<span class="s12-upb"><i style="width:62%"></i></span>62%</span>',
    installing:
      '<span class="s12-upd">' +
      ic('arrow-down-to-line', 'xs') +
      'Installing…</span>',
    restart:
      '<span class="s12-upd go">' +
      ic('rotate-cw', 'xs') +
      'Restart to update</span>',
    error:
      '<span class="s12-upd er">' +
      ic('triangle-alert', 'xs') +
      'Update failed · Retry</span>',
  };
  const tbs = (u) =>
    '<div class="s12-tbs"><span class="grow"></span><div class="a-tbr">' +
    (u || '') +
    need +
    ic('layers') +
    ic('activity') +
    '</div></div>';

  const strip = (o) =>
    '<div class="s12-strip ' +
    (o.down ? 'down' : '') +
    '">' +
    ic(o.icon, 's') +
    '<span class="msg"><b>' +
    o.head +
    '</b> ' +
    (o.rest || '') +
    '</span>' +
    (o.act || '') +
    (o.more
      ? '<span class="s12-more">' +
        o.more +
        ' more' +
        ic('chevron-down', 'xs') +
        '</span>'
      : '') +
    (o.noX ? '' : ib('x')) +
    '</div>';
  const actMem =
    btn('Open processes', 's', 'cpu') + btn('Stop command', 'd', 'square');
  const AL = {
    mem: {
      icon: 'memory-stick',
      head: '“Fix checkout totals” is using 9.2 GB.',
      rest: 'claude · builder runs node (7.8 GB): pnpm test --watch',
      act: actMem,
    },
    grow: {
      icon: 'memory-stick',
      head: '“Landing polish” is growing 1.4 GB/min (6.3 GB now).',
      rest: 'claude runs node (5.9 GB): vite build',
      act: actMem,
    },
    press: {
      icon: 'memory-stick',
      head: 'This Mac is running out of memory.',
      rest: 'codex in “Flaky deploy” runs docker (11 GB): docker compose up',
      act: actMem,
    },
    disk: {
      icon: 'hard-drive',
      head: 'Only 6.1 GB free on the disk (warning below 10 GB).',
      rest: '',
      act: btn('Open Storage', 's'),
    },
    stopping: {
      icon: 'memory-stick',
      head: '“Fix checkout totals” is using 9.2 GB.',
      rest: 'claude · builder runs node (7.8 GB): pnpm test --watch',
      act:
        btn('Open processes', 's', 'cpu') +
        btn('Stopping…', 'd', 'square', 'off'),
    },
  };
  const down = {
    down: true,
    icon: 'plug-zap',
    head: 'Not connected to the local engine.',
    rest: "Geniro's background service isn't answering. Retry starts it again.",
    act: btn('Retry', 's', 'refresh-cw'),
    noX: true,
  };
  const downBusy = {
    down: true,
    icon: 'plug-zap',
    head: 'Not connected to the local engine.',
    rest: 'Starting the background service on your Mac… this can take about 15 seconds.',
    act: btn('Retry', 's', 'loader-circle', 'off'),
    noX: true,
  };
  const alist =
    '<div class="mn" style="width:460px;padding:4px">' +
    [AL.mem, AL.press, AL.disk]
      .map(
        (a) =>
          '<div class="s12-al">' +
          ic(a.icon, 's') +
          '<div class="b"><div class="t">' +
          a.head +
          '</div>' +
          (a.rest ? '<div class="s12-ad">' + a.rest + '</div>' : '') +
          (a.act ? '<div class="a">' + a.act + '</div>' : '') +
          '</div>' +
          ib('x') +
          '</div>',
      )
      .join('') +
    '</div>';
  const ban = (o) =>
    '<div class="s12-ban ' +
    (o.warn ? 'wn' : '') +
    '">' +
    ic(o.icon || (o.warn ? 'triangle-alert' : 'circle-alert'), 's') +
    '<span class="m">' +
    o.m +
    '</span>' +
    (o.act || '') +
    ib('x') +
    '</div>';
  const mac = (title, body, when) =>
    '<div class="s12-mac"><span class="ai" style="font:700 16px/1 var(--sans);color:var(--tx)">G</span><div class="b"><div class="tt"><b>' +
    title +
    '</b><span>' +
    (when || 'now') +
    '</span></div><div class="bd">' +
    body +
    '</div></div></div>';
  const toast = (icon, t, d, act) =>
    '<div class="s12-toast">' +
    ic(icon, 's') +
    '<div class="b"><div class="t">' +
    t +
    '</div>' +
    (d ? '<div class="d">' + d + '</div>' : '') +
    '</div>' +
    (act ? btn(act, 's') : '') +
    ib('x') +
    '</div>';

  const we = (text, ver, desc) =>
    '<div class="s12-we"><div class="m">' +
    text +
    (desc ? '<p>' + desc + '</p>' : '') +
    '</div><span class="v">' +
    ver +
    '</span></div>';
  const wk = (icon, name, entries) =>
    '<div class="s12-wk">' +
    ic(icon, 'xs') +
    name +
    '</div>' +
    entries.join('');
  const wnBody =
    wk('sparkles', 'New', [
      we(
        '<b>Plugins:</b> blocks in a chat’s right panel that run a command you approved and show what it prints',
        '1.349.0',
        'Ask an agent to make one — for example, the last prod deploys. Its command runs only once you approve it, and only in the folders you pick.',
      ),
    ]) +
    wk('trending-up', 'Improved', [
      we(
        '<b>System chats:</b> analyses, team builder chats and project chats now open as ordinary chats in a System section at the bottom of the chat list',
        '1.350.0',
      ),
    ]) +
    wk('bug', 'Fixed', [
      we(
        'A question card shows a picture or text the agent attached to every answer once, instead of under each answer',
        '1.350.1',
      ),
      we(
        'A team’s header timer keeps counting while a member works inside a call it is still answering',
        '1.349.4',
      ),
      we(
        'The “Where the run went” member costs now add up to the run’s total',
        '1.349.4',
      ),
    ]);
  const whatsNew = (since, cur, w, body) =>
    '<div class="dlg" style="width:' +
    (w || 680) +
    'px;display:flex;flex-direction:column"><div class="dl-h"><span class="tr">What’s new in Geniro</span><span class="grow"></span><span class="a-ib">' +
    ic('x') +
    '</span></div><div class="s12-wn-h"><div class="r">' +
    (since ? '<span class="o">' + since + '</span>' + ic('arrow-right') : '') +
    '<span>' +
    cur +
    '</span></div><p>' +
    (since
      ? 'You updated from ' +
        since +
        ' to ' +
        cur +
        '. Every change in between, newest first.'
      : 'What changed in this version.') +
    '</p></div><div class="s12-wn-b">' +
    (body || wnBody) +
    '</div><div class="dl-f"><span class="grow"></span>' +
    btn('Full changelog', 'g') +
    btn('Got it', 'p') +
    '</div></div>';
  const wnFirst = wk('bug', 'Fixed', [
    we(
      'A question card shows a picture or text the agent attached to every answer once, instead of under each answer',
      '1.350.1',
    ),
  ]);

  const lr = (t, p, m, on) =>
    '<div class="s12-lr ' +
    (on ? 'on' : '') +
    '"><div class="t">' +
    t +
    '</div><div class="p">' +
    p +
    '</div><div class="m">' +
    m +
    '</div></div>';
  const rows =
    lr(
      'Fix checkout totals',
      'Running the test suite again…',
      '<span>claude</span><span>working · 12m</span>',
      true,
    ) +
    lr(
      'Stripe webhook retries',
      'Which of the two retry strategies do you prefer?',
      '<span>claude</span><span>needs you · 40m</span>',
    ) +
    lr(
      'Landing polish',
      'Done — the hero now loads the CDN fonts.',
      '<span>Dev team</span><span>completed · 1h</span>',
    ) +
    lr(
      'Flaky deploy',
      'The deploy fails on the second retry because the lock is never released.',
      '<span>codex</span><span>failed · 2h</span>',
    ) +
    lr(
      'Upgrade to React 19',
      'Merged.',
      '<span>Dev team</span><span>completed · yesterday</span>',
    );
  const chatList = '<div class="a-list">' + M.listHead + rows + '</div>';
  const appBody = (extra) =>
    chatList +
    '<div class="a-main" style="position:relative">' +
    M.newChatV1 +
    (extra || '') +
    '</div>';
  const toastWrap = (t) => '<div class="s12-tw">' + t + '</div>';
  const pChats = (stripHtml) =>
    (stripHtml || '') +
    '<div class="ap-h"><span class="ttl grow">Chats</span><span class="ap-ib">' +
    ic('search', 'l') +
    '</span><span class="ap-ib">' +
    ic('square-pen', 'l') +
    '</span></div><div style="flex:1;min-height:0;overflow:hidden">' +
    rows.replace(' on"', '"') +
    '</div>' +
    phoneTabs('Chats');

  return {
    logo,
    win,
    appWin,
    tabWin,
    startup,
    startFail,
    errB,
    onb,
    onLeft,
    onHead,
    onFoot,
    back,
    cont,
    body1,
    body2,
    body2none,
    body3,
    body3check,
    head4,
    opts4,
    teamWays,
    agentPick,
    onbErr,
    pair,
    upd,
    tbs,
    strip,
    AL,
    down,
    downBusy,
    alist,
    ban,
    mac,
    toast,
    whatsNew,
    wnFirst,
    appBody,
    toastWrap,
    pChats,
    STEPS,
  };
};
