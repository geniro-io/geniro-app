const L = require('./lib.cjs');
const A = require('./step11-a.cjs');
const B11 = require('./step11-b.cjs');
const F12 = require('./step12-a.cjs');
const { M, ic, btn, desk, tablet, phone, phoneTabs, pBack, dlg, tabsP } = L;
const {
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
  ent,
} = A;
module.exports = (CUR) => {
  const B12 = F12(CUR);
  const kt = (k, icon, name) =>
    '<span class="s13-kt ' + k + '">' + ic(icon, 'xs') + name + '</span>';
  const tg = (k, name) =>
    '<span class="s13-tg ' + k + '"><i></i>' + name + '</span>';
  const cs = (k, icon, word) =>
    '<span class="s13-cs ' + k + '">' + ic(icon, 'xs') + word + '</span>';
  const we = (text, ver, desc) =>
    '<div class="s12-we"><div class="m">' +
    text +
    (desc ? '<p>' + desc + '</p>' : '') +
    '</div><span class="v">' +
    ver +
    '</span></div>';
  const kh = (k, icon, name) =>
    '<div class="s13-kh">' + kt(k, icon, name) + '</div>';
  const wnBody =
    kh('k1', 'sparkles', 'New') +
    we(
      '<b>Plugins:</b> blocks in a chat’s right panel that run a command you approved and show what it prints',
      '1.349.0',
      'Ask an agent to make one — for example, the last prod deploys. Its command runs only once you approve it.',
    ) +
    kh('k2', 'trending-up', 'Improved') +
    we(
      '<b>System chats:</b> analyses, team builder chats and project chats now open as ordinary chats in a System section',
      '1.350.0',
    ) +
    kh('k3', 'bug', 'Fixed') +
    we(
      'A question card shows a picture or text the agent attached to every answer once',
      '1.350.1',
    ) +
    we(
      'A team’s header timer keeps counting while a member works inside a call it is still answering',
      '1.349.4',
    );
  const whatsNew = (w) => B12.whatsNew('1.349.4', '1.350.1', w || 520, wnBody);
  const lr = (t, p, who, status, time, on) =>
    '<div class="s12-lr ' +
    (on ? 'on' : '') +
    '"><div class="t">' +
    t +
    '</div><div class="p">' +
    p +
    '</div><div class="m"><span>' +
    who +
    '</span>' +
    status +
    '<span>' +
    time +
    '</span></div></div>';
  const ST = {
    run: cs('run', 'loader-circle', 'working'),
    ask: cs('ask', 'message-circle-question', 'needs you'),
    done: cs('done', 'check', 'completed'),
    fail: cs('fail', 'circle-x', 'failed'),
    stop: cs('stop', 'square', 'stopped'),
  };
  const rows =
    lr(
      'Fix checkout totals',
      'Running the test suite again…',
      'claude',
      ST.run,
      '12m',
      true,
    ) +
    lr(
      'Stripe webhook retries',
      'Which of the two retry strategies do you prefer?',
      'claude',
      ST.ask,
      '40m',
    ) +
    lr(
      'Landing polish',
      'Done — the hero now loads the CDN fonts.',
      'Dev team',
      ST.done,
      '1h',
    ) +
    lr(
      'Flaky deploy',
      'The deploy fails on the second retry because the lock is never released.',
      'codex',
      ST.fail,
      '2h',
    ) +
    lr(
      'Upgrade to React 19',
      'Stopped before the migration script ran.',
      'Dev team',
      ST.stop,
      'yesterday',
    );
  const memRows = blk([
    ent(
      'Staging database is read-only',
      'Never run migrations against staging; ask in the data channel first.',
      tg('k1', 'Project') + '<span>acme-api</span><span>saved by codex</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Run the linter before pushing',
      'pnpm lint must pass before a push: CI runs lint without fixing.',
      tg('k3', 'Feedback') +
        '<span>acme-shop</span><span>saved by claude</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Design tokens live in tokens.css',
      'Colours and spacing come from src/styles/tokens.css.',
      tg('k2', 'Reference') + '<span>acme-shop</span><span>imported</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Answer in short paragraphs',
      'Keep replies under five sentences unless asked for detail.',
      tg('k0', 'About you') + '<span>Global</span><span>written by you</span>',
      ic('ellipsis', 's fa'),
    ),
    ent(
      'Checkout totals are rounded per line',
      'Totals round each line before summing; a test that sums first is off by a cent.',
      tg('k1', 'Project') + '<span>waiting · codex · 2 h ago</span>',
      btn('Approve', 'p') + btn('Forget', 'g'),
      's11-att',
    ),
  ]);
  const controls =
    '<div class="row" style="margin-top:14px;gap:12px;flex-wrap:wrap"><div class="a-ni on">' +
    ic('message-square') +
    '<span>Chats</span></div>' +
    btn('Start analysis', 'p') +
    sw(true) +
    '<span class="rad on"></span>' +
    st('ok', 'Ready') +
    '</div>';
  const board = (n) =>
    '<div class="s13-l' +
    n +
    '"><div class="s13-board">' +
    whatsNew(520) +
    '<div style="width:320px"><div class="s13-list" style="width:320px">' +
    rows +
    '</div>' +
    controls +
    '</div><div style="width:440px">' +
    memRows +
    '</div></div></div>';

  const chatList = '<div class="a-list">' + M.listHead + rows + '</div>';
  const newChat = (pop) =>
    chatList +
    '<div class="a-main" style="position:relative">' +
    M.newChatV1 +
    (pop
      ? '<div style="position:absolute;left:50%;margin-left:-298px;top:374px;z-index:3">' +
        M.whoPanel +
        '</div>'
      : '') +
    '</div>';
  const KI = {
    New: ['k1', 'sparkles'],
    Improved: ['k2', 'trending-up'],
    Fixed: ['k3', 'bug'],
    Internal: ['k0', 'wrench'],
  };
  const ver = (v, date, groups, t) =>
    '<div class="s11-v"><div class="s11-vh"><b>' +
    v +
    '</b>' +
    (t ? '<span class="tg">' + t + '</span>' : '') +
    '<span class="dt">' +
    date +
    '</span></div>' +
    groups
      .map(
        (g) =>
          '<div style="margin:10px 0 4px">' +
          kt(KI[g[0]][0], KI[g[0]][1], g[0]) +
          '</div><ul>' +
          g[1].map((x) => '<li>' + x + '</li>').join('') +
          '</ul>',
      )
      .join('') +
    '</div>';
  const changelog =
    '<div>' +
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
    ) +
    ver('1.350.0', 'Nov 28, 2026', [
      [
        'Improved',
        [
          '<b>System chats:</b> thread, team and system analyses, team builder chats and project chats now open as ordinary chats in a System section at the bottom of the chat list.',
        ],
      ],
    ]) +
    '<div class="s11-seen">You have seen everything below</div>' +
    ver('1.349.4', 'Nov 28, 2026', [
      [
        'Fixed',
        [
          'A team’s header timer keeps counting while a member works inside a call it is still answering.',
          'The “Where the run went” member costs now add up to the run’s total.',
        ],
      ],
    ]) +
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
    ]) +
    '</div>';
  const clBar =
    '<div class="s11-tb">' +
    find('Search changes or a version') +
    sel('All changes') +
    sel('Jump to version') +
    '</div>';
  const main11 = (title, body, pad) =>
    '<div class="pg-main"><div class="pg-hd"><div' +
    (pad ? ' style="padding:0 18px"' : '') +
    '><span class="crumb">' +
    title +
    '</span><span class="saved">' +
    ic('check', 'xs') +
    'Saved</span></div></div><div class="s11-bd"' +
    (pad ? ' style="padding:16px 18px 0"' : '') +
    '>' +
    body +
    '</div></div>';
  const entP = (title, text, meta) =>
    '<div class="s11-e s11-att" style="flex-direction:column;gap:9px"><div class="bd"><div class="t" style="white-space:normal">' +
    title +
    '</div><div class="x">' +
    text +
    '</div><div class="m">' +
    meta +
    '</div></div><div class="a">' +
    btn('Approve', 'p') +
    btn('Forget', 'g') +
    '<span class="grow"></span>' +
    ib('pencil') +
    '</div></div>';
  const S = {
    desk: (pal, th) =>
      desk(
        pal,
        th,
        'Новый чат: одна кнопка «кто отвечает», её меню открыто',
        'message-square',
        newChat(true),
      ),
    tab: (pal, th) =>
      tablet(
        pal,
        th,
        'Планшет: Settings, What’s new с цветными видами изменений',
        'settings',
        B11.nav('What’s new', { w: 208 }) +
          main11(
            'What’s new',
            '<p class="s11-lead">What changed in every Geniro version, newest first.</p>' +
              clBar +
              '<div class="s11-foot">718 versions · this app is 1.350.1</div>' +
              changelog,
            true,
          ),
      ),
    pChats: (pal, th) =>
      phone(
        pal,
        th,
        'Телефон: список чатов с цветными состояниями',
        '<div class="ap-h"><span class="ttl grow">Chats</span><span class="ap-ib">' +
          ic('search', 'l') +
          '</span><span class="ap-ib">' +
          ic('square-pen', 'l') +
          '</span></div><div style="flex:1;min-height:0;overflow:hidden">' +
          rows.replace(' on"', '"') +
          '</div>' +
          phoneTabs('Chats'),
      ),
    pMem: (pal, th) =>
      phone(
        pal,
        th,
        'Телефон: записи памяти на проверке',
        pBack('Memory', 'Settings', '') +
          '<div class="ap-pg2" style="gap:16px;padding-top:12px">' +
          tabsP('Waiting', [
            ['Entries', 42],
            ['Waiting', 3],
            ['Lessons'],
            ['Settings'],
          ]) +
          blk([
            entP(
              'Checkout totals are rounded per line',
              'Totals round each line before summing; a test that sums first is off by a cent.',
              tg('k1', 'Project') +
                '<span>acme-shop</span><span>codex · 2 h ago</span>',
            ),
            entP(
              'Prefer the staging preview for screenshots',
              'Local builds miss the CDN fonts, so a screenshot from localhost shows fallback type.',
              tg('k3', 'Feedback') +
                '<span>Global</span><span>claude · yesterday</span>',
            ),
            entP(
              'Deploy checklist lives in the wiki',
              'Link it instead of copying the steps into a chat.',
              tg('k2', 'Reference') +
                '<span>acme-api</span><span>claude · Nov 27</span>',
            ),
          ]) +
          '</div>' +
          phoneTabs('More'),
      ),
  };
  return {
    B12,
    kt,
    tg,
    cs,
    ST,
    whatsNew,
    rows,
    memRows,
    controls,
    board,
    changelog,
    S,
    kh,
  };
};
