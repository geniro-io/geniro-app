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
let CUR = path.join(__dirname, '..', 'shots', 'current-step-9');
const css9 = fs.readFileSync(path.join(__dirname, 'step9.css'), 'utf8');
const pcA = '#7ba4d8';
const place = (p) =>
  p === 'global'
    ? '<span class="k9-pl">' + ic('globe', 'xs') + 'Global</span>'
    : p === 'atlas'
      ? '<span class="k9-pl"><i style="background:' + pcA + '"></i>Atlas</span>'
      : '<span class="k9-pl">' +
        avs(['m', 'k'], 'var(--bg2)') +
        'Dev Team</span>';
const tagWait = (t) => '<span class="sc att">' + t + '</span>';
const D = {
  rel: {
    t: 'Release checklist',
    w: 'Before tagging a release or opening a release pull request.',
    p: 'global',
    m: '2.1 KB · 2h ago',
  },
  gate: {
    t: 'Payments: gateway client rules',
    w: 'Before touching anything under src/gateway or a refund flow.',
    p: 'atlas',
    m: '4.8 KB · yesterday',
    mark: tagWait('Change'),
    cls: 'wait',
  },
  stage: {
    t: 'Staging database',
    w: 'Before seeding or migrating the staging database.',
    p: 'atlas',
    m: '880 B · Mon',
  },
  rev: {
    t: 'Review checklist',
    w: 'When reviewing a diff before a pull request.',
    p: 'team',
    m: '1.2 KB · 21 Nov',
  },
  safari: {
    t: 'Safari e2e: the legacy cookie path',
    w: 'When an end-to-end test fails only on WebKit.',
    p: 'atlas',
    m: '640 B · 12m ago',
    mark: tagWait('New'),
    cls: 'wait',
  },
  branch: {
    t: 'How we name branches',
    w: 'Before creating a branch or opening a pull request.',
    p: 'global',
    m: '910 B · 3 Nov',
    mark: '<span class="sc">Search only</span>',
  },
  old: {
    t: 'Old deployment runbook',
    w: 'When deploying by hand.',
    p: 'global',
    m: '620 B · 2 Oct',
    mark: '<span class="sc">Archived</span>',
    cls: 'arch',
  },
};
const row = (d, o = {}) =>
  '<div class="k9-r ' +
  (d.cls || '') +
  ' ' +
  (o.on ? 'on' : '') +
  '"><div class="t"><span class="tr">' +
  (o.t || d.t) +
  '</span><span class="grow"></span>' +
  (d.mark || '') +
  '</div><div class="w">' +
  (o.w || d.w) +
  '</div><div class="m">' +
  place(d.p) +
  '<span>·</span><span class="num tr">' +
  d.m +
  '</span></div></div>';
const qf = (on = 'All', o = {}) =>
  '<div class="k9-qf">' +
  [
    ['All', 6],
    ['Waiting', 2],
    ['Archived', 1],
  ]
    .map(
      ([t, n]) =>
        '<span class="l-q ' +
        (t === on ? 'on' : '') +
        (t === 'Waiting' ? ' at' : '') +
        '">' +
        t +
        ' <span class="n num">' +
        n +
        '</span></span>',
    )
    .join('') +
  '<span class="grow"></span><span class="l-q" style="color:var(--tx)">' +
  (o.place || 'All places') +
  ic('chevron-down', 'xs') +
  '</span></div>';
const listCol = (sel, o = {}) =>
  '<div class="k9-list"><div class="k9-lh"><div class="find">' +
  ic('search', 's') +
  (o.q
    ? '<span style="color:var(--tx)">' + o.q + '</span>'
    : 'Search documents') +
  '</div>' +
  qf(o.filter || 'All', o) +
  '</div><div class="k9-rows">' +
  (o.rows || ['gate', 'safari', 'rel', 'stage', 'rev', 'branch'])
    .map((k) => row(D[k], { on: k === sel }))
    .join('') +
  '</div></div>';
const pageHd = () =>
  '<div class="pg-hd"><div style="max-width:none;padding:0 14px 0 20px"><span class="crumb">Knowledge</span><span class="fa num" style="font-size:12.5px">6</span><span class="grow"></span>' +
  btn('New document', 'p', 'plus') +
  '</div></div>';
const docTabs = (on, list) =>
  '<div class="row" style="gap:2px">' +
  (
    list || [
      ['Document', 0],
      ['History', 2],
    ]
  )
    .map(
      ([t, n]) =>
        '<span class="ins-tab ' +
        (t === on ? 'on' : '') +
        '">' +
        t +
        (n ? ' <span class="n num">' + n + '</span>' : '') +
        '</span>',
    )
    .join('') +
  '</div>';
const docHead = (t, p, o = {}) =>
  '<div class="k9-dh">' +
  (o.back
    ? '<span class="a-ib" style="margin-left:-8px">' +
      ic('panel-left') +
      '</span>'
    : '') +
  '<span class="ttl">' +
  t +
  '</span><span style="font-size:12px;color:var(--tx3)">' +
  place(p) +
  '</span><span class="grow"></span>' +
  (o.actions !== undefined
    ? o.actions
    : btn('Edit', 's', 'pencil') +
      '<span class="a-ib">' +
      ic('ellipsis') +
      '</span>') +
  '</div>';
const meta = (o = {}) =>
  '<div class="k9-meta"><span class="h">' +
  (o.handle || 'release-checklist') +
  ic('copy', 'xs fa') +
  '</span><span>' +
  (o.mode || 'In every chat’s index') +
  '</span><span class="num">' +
  (o.rev || 'rev 2 · 2.1 KB') +
  '</span><span>' +
  (o.upd || 'changed 2h ago by you') +
  '</span>' +
  (o.read === false
    ? ''
    : '<span>' + (o.read || 'last read 40m ago by claude') + '</span>') +
  '</div>';
const when = (t) => '<div class="k9-when"><b>When to read</b>' + t + '</div>';
const mdRel =
  '<div class="k9-md k9-read"><h3>Release checklist</h3><ol><li>Run the full check.</li><li>Fold the changelog fragments.</li><li>Tag the release only from <code>main</code>.</li></ol><h4>After the tag</h4><ul><li>Watch the release workflow.</li><li>Announce in #releases.</li><li>Close the milestone.</li></ul></div>';
const diffGate =
  '<div class="k9-diff"><div class="hk">@@ Gateway client @@</div><div>  - Every change needs a regression test.</div><div class="rm">- - Idempotency keys on refund calls.</div><div class="ad">+ - Idempotency keys on every call, refunds included.</div><div class="ad">+ - Retry only on 429 and 503, with the Retry-After the gateway sent.</div><div>  - Never log a card number.</div></div>';
const diffRel =
  '<div class="k9-diff"><div class="hk">@@ After the tag @@</div><div>  - Watch the release workflow.</div><div>  - Announce in #releases.</div><div class="ad">+ - Close the milestone.</div></div>';
const propBar = (who, what, o = {}) =>
  '<div class="k9-prop' +
  (o.q ? ' q' : '') +
  '">' +
  ic(o.icon || 'message-circle-question', 's ' + (o.q ? 'fa' : 'att')) +
  '<div class="grow" style="min-width:0"><div class="tr" style="font-weight:500">' +
  who +
  '</div><div class="tr" style="font-size:12px;color:var(--tx2)">' +
  what +
  '</div></div>' +
  (o.actions !== undefined
    ? o.actions
    : btn('Reject', 'g') + btn('Approve', 'p')) +
  '</div>';
const revList = (rows) =>
  '<div class="k9-rev">' +
  rows
    .map(
      ([r, c, s, pm, on]) =>
        '<div class="i ' +
        (on ? 'on' : '') +
        '"><div class="row" style="gap:7px"><b>' +
        r +
        '</b>' +
        (c ? '<span class="sc">' + c + '</span>' : '') +
        '<span class="grow"></span><span class="num fa" style="font-size:11.5px">' +
        pm +
        '</span></div><div style="color:var(--tx2);margin-top:2px">' +
        s +
        '</div></div>',
    )
    .join('') +
  '</div>';
const edText =
  '# Release checklist\n\n1. Run the full check.\n2. Fold the changelog fragments.\n3. Tag the release only from main.\n\n## After the tag\n\n- Watch the release workflow.\n- Announce in #releases.\n- Close the milestone.';
const editBody = () =>
  '<div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:12px"><div><div class="fl">Title</div><div class="inp">Release checklist</div></div><div><div class="fl">Place</div><div class="inp row" style="justify-content:space-between">' +
  place('global') +
  ic('chevron-down', 'xs fa') +
  '</div></div></div><div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:12px"><div><div class="fl">When to read<span class="h">agents see this line in their index</span></div><div class="inp">Before tagging a release or opening a release pull request.</div></div><div><div class="fl">Handle</div><div class="inp" style="font-family:var(--mono);font-size:12.5px">release-checklist</div></div></div><div><div class="fl">Text<span class="h">Markdown · 2.1 KB of 256 KB</span><span class="seg3" style="margin-left:8px"><span class="on">Write</span><span>Preview</span></span></div><div class="k9-ed">' +
  edText +
  '</div></div>';
const docPane = (kind, o = {}) => {
  if (kind === 'doc')
    return (
      '<div class="k9-doc">' +
      docHead('Release checklist', 'global', o) +
      '<div class="k9-db">' +
      docTabs('Document') +
      meta() +
      when('Before tagging a release or opening a release pull request.') +
      mdRel +
      '</div></div>'
    );
  if (kind === 'review')
    return (
      '<div class="k9-doc">' +
      docHead('Payments: gateway client rules', 'atlas', o) +
      '<div class="k9-db">' +
      propBar(
        'claude proposes a change',
        'from “Refund flow fix” · 12m ago · the next read returns it once approved',
      ) +
      docTabs('Proposed change', [
        ['Proposed change', 0],
        ['Current text', 0],
        ['History', 3],
      ]) +
      when('Before touching anything under src/gateway or a refund flow.') +
      diffGate +
      '<div class="row" style="font-size:12px;color:var(--tx3);gap:10px"><span class="num"><span class="ok">+2</span> <span class="bad">−1</span></span><span class="grow"></span>' +
      btn('Copy proposed text', 'g', 'copy') +
      '</div></div></div>'
    );
  if (kind === 'history')
    return (
      '<div class="k9-doc">' +
      docHead('Release checklist', 'global', o) +
      '<div class="k9-db">' +
      docTabs('History') +
      '<div style="display:flex;gap:16px;align-items:flex-start;min-width:0">' +
      revList([
        ['rev 2', 'Current', 'Saved by you · 2h ago', '+1', 1],
        ['rev 1', '', 'Saved by you · 29 Nov', '+11', 0],
      ]) +
      '<div class="grow" style="min-width:0">' +
      diffRel +
      '<div class="row" style="margin-top:10px;font-size:12.5px;color:var(--tx3)"><span class="grow">This is the current text.</span></div></div></div></div></div>'
    );
  if (kind === 'edit')
    return (
      '<div class="k9-doc">' +
      docHead('Release checklist', 'global', {
        actions: btn('Cancel', 'g') + btn('Save', 'p'),
      }) +
      '<div class="k9-db">' +
      editBody() +
      '</div></div>'
    );
  return '';
};
const main = (inner, o = {}) =>
  '<div class="pg-main" style="border-radius:' +
  (o.r || 10) +
  'px 0 0 0">' +
  pageHd() +
  '<div style="flex:1;min-height:0;display:flex">' +
  inner +
  '</div></div>';
const pTab = (list, on) =>
  '<div class="row" style="gap:2px">' +
  list
    .map(
      (t) =>
        '<span class="ins-tab ' +
        (t === on ? 'on' : '') +
        '" style="height:32px;font-size:14px;padding:0 12px">' +
        t +
        '</span>',
    )
    .join('') +
  '</div>';
const S = {
  deskA: (pal, th) =>
    desk(
      pal,
      th,
      'Knowledge, десктоп: список и открытый документ',
      'book-open',
      main(listCol('rel') + docPane('doc')),
    ),
  deskB: (pal, th) =>
    desk(
      pal,
      th,
      'Knowledge, десктоп: агент предлагает изменение',
      'book-open',
      main(
        listCol('gate', { filter: 'Waiting', rows: ['gate', 'safari'] }) +
          docPane('review'),
      ),
    ),
  deskC: (pal, th) =>
    desk(
      pal,
      th,
      'Knowledge, десктоп: правка документа',
      'book-open',
      main(listCol('rel') + docPane('edit')),
    ),
  tab: (pal, th) =>
    tablet(
      pal,
      th,
      'Knowledge, планшет: история документа, список свёрнут',
      'book-open',
      main(docPane('history', { back: true }), { r: 12 }),
    ),
  phoneA: (pal, th) =>
    phone(
      pal,
      th,
      'Knowledge, телефон: список',
      '<div class="ap-h"><span class="ap-ib" style="margin-left:-10px">' +
        ic('chevron-left', 'l') +
        '</span><span class="ttl grow">Knowledge</span><span class="ap-ib">' +
        ic('search', 'l') +
        '</span><span class="ap-ib" style="background:var(--ac);color:var(--ac-ink)">' +
        ic('plus', 'l') +
        '</span></div><div class="ap-qf">' +
        [
          ['All', 6],
          ['Waiting', 2],
          ['Archived', 1],
        ]
          .map(
            ([t, n]) =>
              '<span class="l-q ' +
              (t === 'All' ? 'on' : '') +
              (t === 'Waiting' ? ' at' : '') +
              '">' +
              t +
              ' <span class="n num">' +
              n +
              '</span></span>',
          )
          .join('') +
        '<span class="l-q" style="color:var(--tx)">All places' +
        ic('chevron-down', 'xs') +
        '</span></div><div class="ap-pg2" style="gap:0;padding:4px 6px 0">' +
        ['gate', 'safari', 'rel', 'stage', 'rev']
          .map((k) => row(D[k]))
          .join('') +
        '</div>' +
        phoneTabs('More'),
    ),
  phoneB: (pal, th) =>
    phone(
      pal,
      th,
      'Knowledge, телефон: документ',
      pBack(
        'Release checklist',
        'Global · rev 2',
        '<span class="ap-ib">' +
          ic('pencil', 'l') +
          '</span><span class="ap-ib">' +
          ic('ellipsis', 'l') +
          '</span>',
      ) +
        '<div class="ap-pg2" style="padding-top:12px;gap:14px">' +
        pTab(['Document', 'History'], 'Document') +
        meta({ read: 'last read 40m ago' }) +
        when('Before tagging a release or opening a release pull request.') +
        mdRel +
        '</div>' +
        phoneTabs('More'),
    ),
  phoneC: (pal, th) =>
    phone(
      pal,
      th,
      'Knowledge, телефон: проверка предложения агента',
      pBack('Payments: gateway client rules', 'Atlas · change waiting', '') +
        '<div class="ap-pg2" style="padding-top:12px;gap:14px">' +
        propBar(
          'claude proposes a change',
          'from “Refund flow fix” · 12m ago',
          { actions: '' },
        ) +
        when('Before touching anything under src/gateway or a refund flow.') +
        diffGate +
        '<div class="row" style="font-size:13px;color:var(--tx3)"><span class="num"><span class="ok">+2</span> <span class="bad">−1</span></span><span class="grow"></span>' +
        btn('Copy proposed text', 'g', 'copy') +
        '</div></div><div style="background:var(--bg2);padding:10px 14px 0;border-top:1px solid var(--line)"><div class="row" style="gap:10px"><span class="btn s" style="flex:1;height:44px;justify-content:center;font-size:15px;border-radius:12px">Reject</span><span class="btn p" style="flex:1;height:44px;justify-content:center;font-size:15px;border-radius:12px">Approve</span></div>' +
        M.homeBar +
        '</div>',
    ),
  phoneD: (pal, th) =>
    phone(
      pal,
      th,
      'Knowledge, телефон: правка документа',
      '<div class="ap-th"><span class="ap-ib">' +
        ic('x', 'l') +
        '</span><div class="grow" style="min-width:0"><div class="t tr">Edit document</div><div class="s"><span class="tr">release-checklist</span></div></div>' +
        btn('Save', 'p') +
        '</div><div class="ap-pg2" style="padding-top:14px;gap:14px"><div><div class="fl">Title</div><div class="inp">Release checklist</div></div><div><div class="fl">When to read</div><div class="inp">Before tagging a release or opening a release pull request.</div></div><div><div class="fl">Place</div><div class="inp row" style="justify-content:space-between">' +
        place('global') +
        ic('chevron-down', 'xs fa') +
        '</div></div><div><div class="fl">Text<span class="h">2.1 KB</span></div><div class="k9-ed" style="min-height:260px">' +
        edText.split('\n').slice(0, 9).join('\n') +
        '</div></div></div><div style="background:var(--bg2)">' +
        M.homeBar +
        '</div>',
    ),
};
const specs = (pal, th) => {
  const w = wrapper(pal, th);
  const g = [
    [
      'Список',
      [
        w(
          372,
          'Строка документа: ждёт проверки (новый и изменение), обычная, выбранная, только поиск, в архиве, длинный заголовок. Место — точка проекта, аватары команды или «Global».',
          '<div style="background:var(--bg2);border-radius:10px;padding:6px">' +
            row(D.safari) +
            row(D.gate) +
            row(D.rel) +
            row(D.stage, { on: true }) +
            row(D.rev) +
            row(D.branch) +
            row(D.old) +
            row(
              { ...D.rel, m: '254 KB · 2h ago' },
              {
                t: 'A deliberately long document title that has to be cut before the mark at its right',
                w: 'A when-to-read line that also runs long enough to be cut on its second line, so every row keeps a height you can predict whatever is written in it.',
              },
            ) +
            '</div>',
        ),
        w(
          372,
          'Фильтры: всё, ждёт проверки, архив; место — одним чипом. Поиск подсвечивает найденное.',
          '<div style="display:flex;flex-direction:column;gap:14px"><div style="background:var(--bg2);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:8px"><div class="find">' +
            ic('search', 's') +
            'Search documents</div>' +
            qf('Waiting') +
            '</div><div style="background:var(--bg2);border-radius:10px;padding:10px 12px 6px;display:flex;flex-direction:column;gap:8px"><div class="find">' +
            ic('search', 's') +
            '<span style="color:var(--tx)">gateway</span><span class="grow"></span>' +
            ic('x', 'xs') +
            '</div>' +
            qf('All', { place: 'Atlas' }) +
            row(D.gate, {
              t: 'Payments: <mark>gateway</mark> client rules',
              w: 'Before touching anything under src/<mark>gateway</mark> or a refund flow.',
            }) +
            '</div></div>',
        ),
        w(
          280,
          'Выбор места.',
          '<div class="mn"><div class="mn-i on">' +
            ic('layers', 's') +
            '<span>All places</span><span class="r">' +
            ic('check', 's') +
            '</span></div><div class="mn-sep"></div><div class="mn-i">' +
            ic('globe', 's') +
            '<span>Global</span><span class="r num">3</span></div><div class="mn-i"><i class="l-gd" style="background:' +
            pcA +
            '"></i><span>Atlas</span><span class="r num">3</span></div><div class="mn-i">' +
            avs(['m', 'k'], 'var(--bg3)') +
            '<span>Dev Team</span><span class="r num">1</span></div></div>',
        ),
        w(
          372,
          'Пусто: документов нет; ничего не найдено; ничего не ждёт проверки.',
          '<div style="display:flex;flex-direction:column;gap:10px"><div class="emp6" style="background:var(--bg2);border-radius:10px;padding:22px 16px">' +
            ic('book-open', 'l fa') +
            '<b>No documents yet</b><span>Documents agents read when a task calls for them.</span><div class="row" style="margin-top:6px">' +
            btn('New document', 'p', 'plus') +
            '</div></div><div class="emp6" style="background:var(--bg2);border-radius:10px;padding:18px 16px"><b>Nothing found for “gatewey”</b><span>Every word must appear in the title, the when-to-read line or the text.</span></div><div class="emp6" style="background:var(--bg2);border-radius:10px;padding:18px 16px"><b>Nothing waits for review</b><span>What agents propose lands here when you review their writes.</span></div></div>',
        ),
      ],
    ],
    [
      'Документ',
      [
        w(
          640,
          'Шапка и строка сведений: имя-ссылка с копированием, попадает ли документ в индекс каждого чата, версия, кто и когда менял, кто последним читал.',
          '<div style="background:var(--bg2);border-radius:10px;overflow:hidden">' +
            docHead('Release checklist', 'global') +
            '<div style="padding:14px 24px 16px;display:flex;flex-direction:column;gap:12px">' +
            docTabs('Document') +
            meta() +
            when(
              'Before tagging a release or opening a release pull request.',
            ) +
            '</div></div>',
          '',
        ),
        w(
          640,
          'Только поиск и архив: то же место, другая надпись; у архивного — «Restore» вместо «Edit».',
          '<div style="display:flex;flex-direction:column;gap:10px"><div style="background:var(--bg2);border-radius:10px;overflow:hidden">' +
            docHead('How we name branches', 'global') +
            '<div style="padding:12px 24px 14px">' +
            meta({
              handle: 'how-we-name-branches',
              mode: 'Search only — agents find it, no chat starts with it',
              rev: 'rev 1 · 910 B',
              upd: 'changed 3 Nov by you',
              read: false,
            }) +
            '</div></div><div style="background:var(--bg2);border-radius:10px;overflow:hidden">' +
            docHead('Old deployment runbook', 'global', {
              actions:
                btn('Restore', 's', 'rotate-ccw') +
                '<span class="a-ib">' +
                ic('ellipsis') +
                '</span>',
            }) +
            '<div style="padding:12px 24px 14px">' +
            meta({
              handle: 'old-deployment-runbook',
              mode: 'Archived — agents no longer find it',
              rev: 'rev 4 · 620 B',
              upd: 'archived 2 Oct by you',
              read: false,
            }) +
            '</div></div></div>',
          '',
        ),
        w(
          260,
          'Меню документа; у архивного вместо «Archive» — «Delete».',
          '<div class="mn"><div class="mn-i">' +
            ic('download', 's') +
            '<span>Export as Markdown</span></div><div class="mn-i">' +
            ic('search', 's') +
            '<span>Search only</span></div><div class="mn-i">' +
            ic('archive', 's') +
            '<span>Archive</span></div><div class="mn-sep"></div><div class="mn-i" style="color:var(--bad)">' +
            ic('trash-2', 's bad') +
            '<span>Delete</span></div></div>',
        ),
        w(
          640,
          'Вкладка History: слева версии, справа — что изменила выбранная; у старой версии — «Restore».',
          '<div style="display:flex;gap:16px;align-items:flex-start">' +
            revList([
              [
                'rev 3',
                'Current',
                'Approved by you · from claude · 2h ago',
                '+2 −1',
                0,
              ],
              ['rev 2', '', 'Saved by you · 29 Nov', '+1', 1],
              ['rev 1', '', 'Saved by you · 12 Nov', '+11', 0],
            ]) +
            '<div class="grow" style="min-width:0">' +
            diffRel +
            '<div class="row" style="margin-top:10px"><span class="fa grow" style="font-size:12.5px">Restoring makes a new revision; nothing is lost.</span>' +
            btn('Restore rev 2', 's', 'rotate-ccw') +
            '</div></div></div>',
          'sp-col',
        ),
      ],
    ],
    [
      'Проверка записей агентов',
      [
        w(
          640,
          'Агент предлагает изменение: кто, из какого треда, разница и два действия. Метка — прямая полоска.',
          '<div style="display:flex;flex-direction:column;gap:12px">' +
            propBar(
              'claude proposes a change',
              'from “Refund flow fix” · 12m ago · the next read returns it once approved',
            ) +
            diffGate +
            '</div>',
          'sp-col',
        ),
        w(
          640,
          'Агент предлагает новый документ: текст показан как есть, без разметки, чтобы ничего не скрылось.',
          '<div style="display:flex;flex-direction:column;gap:12px">' +
            propBar(
              'Tess proposes a new document',
              'from “Flaky e2e on Safari” · in Atlas · 640 B',
            ) +
            when('When an end-to-end test fails only on WebKit.') +
            '<div class="k9-raw"># Safari e2e\n\nThe checkout spec needs the legacy cookie path on WebKit.\nSet it in the test config; see the comment there.\n\n&lt;!-- keep until Safari 19 --&gt;</div></div>',
          'sp-col',
        ),
        w(
          640,
          'Предложение устарело: документ с тех пор изменился. «Approve» не предлагается — только забрать текст.',
          propBar(
            'This proposal is out of date',
            'The document changed after claude wrote it. Copy what you need and reject it.',
            {
              q: true,
              icon: 'history',
              actions:
                btn('Copy proposed text', 's', 'copy') + btn('Reject', 'g'),
            },
          ),
          'sp-col',
        ),
        w(
          400,
          'Подтверждение.',
          dlg(
            360,
            'Approve this text?',
            '<div style="padding:14px 18px;font-size:13px;line-height:1.5;color:var(--tx2)">The next read returns this text. A run already going keeps its index until it ends.</div>',
            '<span class="grow"></span>' +
              btn('Cancel', 'g') +
              btn('Approve', 'p'),
          ),
        ),
      ],
    ],
    [
      'Правка',
      [
        w(
          660,
          'Поля документа. Текст — простым редактором без живой разметки (документ бывает до 256 КБ); «Preview» — по нажатию.',
          '<div style="background:var(--bg2);border-radius:10px;overflow:hidden;display:flex;height:470px">' +
            docPane('edit') +
            '</div>',
          '',
        ),
        w(
          640,
          'Не сохранилось: документ изменён в другом месте — набранное остаётся; и пустой заголовок.',
          '<div style="display:flex;flex-direction:column;gap:12px"><div class="pg-hd" style="background:var(--bg2);border-bottom:0;border-radius:8px"><div style="max-width:none;padding:0 12px 0 16px"><span class="crumb">Release checklist</span><span class="saved" style="color:var(--att)">' +
            ic('triangle-alert', 'xs') +
            'Changed elsewhere · your text is kept</span><span class="grow"></span>' +
            btn('Reload', 's') +
            btn('Save', 'p', '', 'off') +
            '</div></div><div style="background:var(--bg2);border-radius:8px;padding:12px 16px"><div class="fl">Title</div><div class="inp" style="box-shadow:inset 0 0 0 1px var(--bad)">&nbsp;</div><div style="font-size:12px;color:var(--bad);margin-top:5px">Give the document a title.</div></div></div>',
        ),
      ],
    ],
    [
      'Окна',
      [
        w(
          400,
          'Удаление документа.',
          dlg(
            360,
            'Delete “Old deployment runbook”?',
            '<div style="padding:14px 18px;font-size:13px;line-height:1.5;color:var(--tx2)">Its text and every version go. This cannot be undone.</div>',
            '<span class="grow"></span>' +
              btn('Cancel', 'g') +
              btn('Delete', 'd', 'trash-2'),
          ),
        ),
        w(
          400,
          'Когда удаляют проект или команду с документами — что с ними делать.',
          dlg(
            360,
            'Delete Atlas?',
            '<div style="padding:12px 14px;display:flex;flex-direction:column;gap:4px"><div style="font-size:12.5px;color:var(--tx2);padding:0 4px 6px">Its 3 knowledge documents:</div><div class="radio-c on"><i class="rad on"></i><div><div style="font-weight:500">Move them to Global</div><div style="font-size:12px;color:var(--tx2)">Every agent can still read them.</div></div></div><div class="radio-c"><i class="rad"></i><div><div style="font-weight:500">Delete them too</div></div></div></div>',
            '<span class="grow"></span>' +
              btn('Cancel', 'g') +
              btn('Delete project', 'd', 'trash-2'),
          ),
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
    pageHead('Редизайн Geniro — шаг 9', css9),
    '<div class="eyebrow">Редизайн Geniro · шаг 9 из 13</div>',
    '<h1>Knowledge</h1>',
    '<p class="lead">Документы, которые агенты читают, когда этого требует задача. Устроено как Chats: слева список, справа документ — без перехода со страницы на страницу.</p>',
    themeBar,
    '<section style="margin-top:8px"><h2>Экраны</h2><div class="two">',
    figc(
      1280,
      800,
      S.deskA(pal, th),
      'Десктоп 1280 × 800: список и открытый документ. Данные синтетические.',
    ),
    figc(
      1280,
      800,
      S.deskB(pal, th),
      'Десктоп: фильтр «Waiting» и предложение агента — разница, «Reject» и «Approve» прямо на документе.',
    ),
    figc(
      1280,
      800,
      S.deskC(pal, th),
      'Десктоп: правка документа на том же месте, список остаётся.',
    ),
    '</div><div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">',
    figc(
      834,
      1112,
      S.tab(pal, th),
      'Планшет: документ на всю ширину (список свёрнут), вкладка History',
      'tabf',
    ),
    figc(390, 844, S.phoneA(pal, th), 'Телефон: список (раздел More)'),
    figc(390, 844, S.phoneB(pal, th), 'Телефон: документ'),
    '</div><div class="ph3">',
    figc(
      390,
      844,
      S.phoneC(pal, th),
      'Телефон: проверка предложения, кнопки внизу',
    ),
    figc(390, 844, S.phoneD(pal, th), 'Телефон: правка'),
    '</div></section>',
    '<section><h2>Что остаётся и что меняется</h2><div class="rule">',
    '<div><h3>Остаётся</h3><ul><li>Три места: Global, проект, команда. Имя-ссылка документа и «Copy reference».</li><li>Документ либо в индексе каждого чата, либо «Search only»; архив; история версий с возвратом.</li><li>Записи агентов ждут вашей проверки; устаревшее предложение не одобряется, его текст можно забрать.</li><li>Текст на проверке показывается как есть, без разметки; редактор без живого предпросмотра.</li></ul></div>',
    '<div><h3>Меняется</h3><ul><li>Список и документ на одном экране, как в Chats; на планшете список сворачивается, на телефоне — отдельные экраны.</li><li>Вместо двух выпадающих списков — быстрые фильтры «All · Waiting · Archived» и один чип места.</li><li>Строка списка без рамки; ждущая проверки помечена прямой полоской.</li><li>История и предложение агента — вкладки документа, а не отдельные страницы.</li><li>«When to read» — строка под сведениями, без рамки; сведения о документе собраны в одну строку вверху.</li></ul></div>',
    '</div></section>',
    '<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>',
    specs(pal, th),
    '</section>',
    '<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 9 принят» в чате или напишите, что поправить.</p><div class="qs"><div>',
    '<fieldset class="q"><legend>1. Устройство страницы</legend>' +
      optc(
        'kn-layout',
        'split',
        'Список слева, документ справа',
        'Как в Chats.',
        true,
      ) +
      optc(
        'kn-layout',
        'pages',
        'Страница списка, затем страница документа',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>2. Фильтры списка</legend>' +
      optc(
        'kn-filters',
        'quick',
        'Быстрые фильтры All · Waiting · Archived и чип места',
        '',
        true,
      ) +
      optc('kn-filters', 'selects', 'Два выпадающих списка', 'Как сейчас.') +
      '</fieldset>',
    '<fieldset class="q"><legend>3. История версий</legend>' +
      optc('kn-history', 'tab', 'Вкладка документа', '', true) +
      optc('kn-history', 'page', 'Отдельная страница', 'Как сейчас.') +
      '</fieldset>',
    '</div><div>',
    '<fieldset class="q"><legend>4. Проверка записи агента</legend>' +
      optc(
        'kn-review',
        'inline',
        'На самом документе: полоса с «Reject» и «Approve», разница под ней',
        '',
        true,
      ) +
      optc('kn-review', 'page', 'Отдельная страница проверки', 'Как сейчас.') +
      '</fieldset>',
    '<fieldset class="q"><legend>5. Сведения о документе</legend>' +
      optc(
        'kn-meta',
        'top',
        'Одной строкой вверху, вместе с «кто последним читал»',
        '',
        true,
      ) +
      optc('kn-meta', 'bottom', 'Внизу под текстом', 'Как сейчас.') +
      '</fieldset>',
    '<fieldset class="q"><legend>6. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 9" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>',
    '</div></div></section>',
    '<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p><div class="shots5" style="grid-template-columns:repeat(4,minmax(0,1fr))">',
    img(
      'd-list.png',
      'Сейчас: список документов',
      'Список: строки в рамках, два выпадающих фильтра',
    ),
    img(
      'd-document.png',
      'Сейчас: документ',
      'Документ — отдельная страница; сведения внизу',
    ),
    img('d-document-menu.png', 'Сейчас: меню документа', 'Меню документа'),
    img('d-history.png', 'Сейчас: история', 'История — ещё одна страница'),
    '</div></section>',
    '<section><h2>Дальше</h2><p class="lead">Шаг 10 — Stats.</p></section>',
    pageFoot(),
  ].join('\n');
const out = page(process.argv[3] || 'ink', process.argv[4] || 'dark');
fs.writeFileSync(path.join(__dirname, '..', 'step-9-knowledge.html'), out);
if (process.argv[2]) {
  if (process.argv[5]) CUR = process.argv[5];
  fs.writeFileSync(
    process.argv[2],
    page(process.argv[3] || 'ink', process.argv[4] || 'dark'),
  );
}
console.log(JSON.stringify({ bytes: out.length }));
