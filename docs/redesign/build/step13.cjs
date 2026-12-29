const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const A = require('./step11-a.cjs');
const F13 = require('./step13-a.cjs');
const { M, ic, btn, figc, optc, wrapper, dlg, pageHead, pageFoot, themeBar } =
  L;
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
} = A;
let CUR = path.join(__dirname, '..', 'shots', 'current-step-12');
const css13 =
  fs.readFileSync(path.join(__dirname, 'step11.css'), 'utf8') +
  fs.readFileSync(path.join(__dirname, 'step12.css'), 'utf8') +
  fs.readFileSync(path.join(__dirname, 'step13.css'), 'utf8');
const page = (pal, th) => {
  const B = F13(CUR);
  const B12 = B.B12;
  const w = wrapper(pal, th);
  const stack = (parts, gap) =>
    '<div style="display:flex;flex-direction:column;gap:' +
    (gap || 10) +
    'px">' +
    parts.join('') +
    '</div>';
  const lab = (t) => '<div class="s13-lab">' + t + '</div>';
  const swa = (v, name, desc) =>
    '<div><div class="c" style="background:var(' +
    v +
    ')"></div><div class="n">' +
    name +
    '</div><div class="d">' +
    desc +
    '</div></div>';
  const ty = (k, sample, style, meta) =>
    '<div class="s13-k">' +
    k +
    '</div><div style="' +
    style +
    ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
    sample +
    '</div><div class="m">' +
    meta +
    '</div>';
  const grid = (n, heads, rows) =>
    '<div class="s13-grid" style="--n:' +
    n +
    '"><div></div>' +
    heads.map((h) => '<div class="h">' + h + '</div>').join('') +
    rows
      .map(
        (r) =>
          '<div class="s13-k">' +
          r[0] +
          '</div>' +
          r
            .slice(1)
            .map((c) => '<div>' + c + '</div>')
            .join(''),
      )
      .join('') +
    '</div>';
  const b = (label, kind, extra, icon) =>
    btn(label, kind, icon || '', extra || '');
  const busy = (label, kind) =>
    '<span class="btn ' +
    kind +
    ' off">' +
    ic('loader-circle', 's') +
    label +
    '</span>';
  const ck = (on) =>
    '<span class="s13-ck ' +
    (on ? 'on' : '') +
    '">' +
    (on ? ic('check') : '') +
    '</span>';
  const demo = (id, title, tok, stage) =>
    '<div class="s13-dm"><div class="hd">' +
    title +
    '<span>' +
    tok +
    '</span><button type="button" class="s13-play" data-play="' +
    id +
    '">' +
    ic('play', 'xs') +
    'Play</button></div><div class="s13-stage" id="' +
    id +
    '">' +
    stage +
    '</div></div>';
  const menu =
    '<div class="mn" style="width:230px"><div class="mn-i">' +
    ic('pencil', 's') +
    'Rename<span class="r"><span class="kbd">F2</span></span></div><div class="mn-i on">' +
    ic('pin', 's') +
    'Pin<span class="r">' +
    ic('check', 's') +
    '</span></div><div class="mn-i">' +
    ic('palette', 's') +
    'Change colour<span class="r">' +
    ic('chevron-right', 'xs') +
    '</span></div><div class="mn-i dis">' +
    ic('git-pull-request', 's') +
    'Open pull request</div><div class="mn-sep"></div><div class="mn-i dng">' +
    ic('archive', 's') +
    'Archive</div></div>';
  const sheetPhone =
    '<div style="position:relative;height:330px;border-radius:14px;overflow:hidden;background:var(--bg2)"><div class="s11-dim"></div><div class="s11-sheet"><i class="grab"></i><div class="ttl">Archived chats</div>' +
    [
      ['Keep for ever', 1],
      ['Delete after a week'],
      ['Delete after 30 days'],
      ['Delete after a year'],
    ]
      .map(
        (o) =>
          '<div class="s11-so ' +
          (o[1] ? 'on' : '') +
          '">' +
          o[0] +
          (o[1] ? ic('check', 's') : '') +
          '</div>',
      )
      .join('') +
    '</div></div>';
  const sideSheet =
    '<div style="height:300px;display:flex;justify-content:flex-end;background:var(--bg2);border-radius:10px;overflow:hidden"><div class="sht" style="width:320px"><div class="sht-h"><b class="grow" style="font-size:14px">Planner</b><span class="a-ib">' +
    ic('x') +
    '</span></div><div style="padding:0 16px">' +
    L.tabsP('Role', [['Role'], ['Instructions'], ['Tools'], ['Stats']]) +
    '</div><div class="sht-b"><div><div class="fl">Role</div><div class="inp">Reads a task and the relevant code and returns a concrete plan.</div></div><div class="srow">Approval<span class="v">auto ' +
    ic('chevron-down', 'xs') +
    '</span></div></div></div></div>';
  const lvCap = [
    'Как решено на шаге 1: палитра Ink. Цвет есть только у «нужно внимание», «готово» и «сбой», и он приглушён.',
    'Рекомендую: Ink и цвет для смысла. Виды изменений, типы записей и состояния получают свой цвет; кнопки и текст остаются нейтральными.',
    'То же и цветной акцент: основная кнопка, выбранный раздел, включённый переключатель и фокус становятся голубыми.',
  ];
  const g = [
    [
      'Цвета',
      [
        w(
          700,
          'Поверхности, текст и линии — нейтральные. В подписи: тёмная тема · светлая.',
          '<div class="s13-sw">' +
            swa('--bg0', 'Window', '#0d0d0d · #e9e9e9') +
            swa('--bg1', 'Side columns', '#131313 · #f2f2f2') +
            swa('--bg2', 'Page', '#181818 · #fcfcfc') +
            swa('--bg3', 'Blocks, fields', '#212121 · #ffffff') +
            swa('--bg4', 'Hover, selected, chips', '#2a2a2a · #e9e9e9') +
            swa('--tx', 'Text', '#ededed · #171717') +
            swa('--tx2', 'Secondary text', '#a1a1a1 · #616161') +
            swa('--tx3', 'Hints, meta', '#707070 · #949494') +
            swa('--ac', 'Primary button', '#f2f2f2 · #171717') +
            '</div>',
        ),
        w(
          700,
          'Цвет для смысла: пять оттенков, у каждого одно значение и мягкая подложка. Состояние и вид всегда подписаны словом и значком — цвет помогает, но не единственный признак.',
          '<div class="s13-sw">' +
            swa('--sky', 'New · working', '#4ab3f4 · #1493d8') +
            swa('--grn', 'Improved · done', '#1fb46a · #12924f') +
            swa('--vio', 'Fixed · third kind', '#8468e8 · #5b3fd0') +
            swa('--att', 'Needs you', '#e0aa68 · #a2671f') +
            swa('--crm', 'Failed', '#f0506e · #d6304f') +
            swa('--sky-s', 'Soft sky', 'tag and row tint') +
            swa('--grn-s', 'Soft green', 'tag tint') +
            swa('--vio-s', 'Soft violet', 'tag tint') +
            swa('--att-soft', 'Soft caramel', 'strip, warning') +
            swa('--crm-s', 'Soft crimson', 'error row') +
            '</div>',
        ),
        w(
          700,
          'Как цвет ложится на элементы: метка вида, метка типа, состояние в строке, точка состояния, черта «нужно внимание».',
          stack(
            [
              '<div class="row" style="gap:8px;flex-wrap:wrap">' +
                B.kt('k1', 'sparkles', 'New') +
                B.kt('k2', 'trending-up', 'Improved') +
                B.kt('k3', 'bug', 'Fixed') +
                B.kt('k0', 'wrench', 'Internal') +
                '</div>',
              '<div class="row" style="gap:8px;flex-wrap:wrap">' +
                B.tg('k1', 'Project') +
                B.tg('k2', 'Reference') +
                B.tg('k3', 'Feedback') +
                B.tg('k0', 'About you') +
                '</div>',
              '<div class="row" style="gap:16px;flex-wrap:wrap;font-size:12.5px;color:var(--tx2)">' +
                B.ST.run +
                B.ST.ask +
                B.ST.done +
                B.ST.fail +
                B.ST.stop +
                '</div>',
              '<div class="row" style="gap:16px;flex-wrap:wrap">' +
                st('ok', 'Ready') +
                st('att', 'Not signed in') +
                st('bad', 'Not installed') +
                st('', 'Update available') +
                '</div>',
              blk([
                A.agent(
                  'square-terminal',
                  'cursor',
                  '2026.11.22-e9042b2',
                  st('att', 'Not signed in'),
                  { att: true, act: btn('Sign in', 's') },
                ),
              ]),
            ],
            14,
          ),
        ),
      ],
    ],
    [
      'Шрифт и размеры',
      [
        w(
          700,
          'Шрифт — системный (на Mac это SF Pro), как сейчас; в приложение ничего не добавляется. Макеты нарисованы шрифтом Inter с теми же размерами. Цифры — равной ширины.',
          '<div class="s13-ty">' +
            ty(
              'Screen title',
              'What would you like to do first?',
              'font-size:24px;font-weight:600;letter-spacing:-.02em',
              '24 / 600',
            ) +
            ty(
              'Phone page title',
              'Chats',
              'font-size:22px;font-weight:650;letter-spacing:-.01em',
              '22 / 650',
            ) +
            ty(
              'Page header',
              'Settings › Memory',
              'font-size:14px;font-weight:600',
              '14 / 600',
            ) +
            ty(
              'Group title',
              'Kept running',
              'font-size:13px;font-weight:600',
              '13 / 600',
            ) +
            ty(
              'Body',
              'Keep the Mac awake while agents work',
              'font-size:13px',
              '13 / 400',
            ) +
            ty(
              'Body on a phone',
              'Keep the Mac awake while agents work',
              'font-size:15px',
              '15 / 400',
            ) +
            ty(
              'Description',
              'Counted from when you archived the chat.',
              'font-size:12.5px;color:var(--tx2)',
              '12.5 / 400',
            ) +
            ty(
              'Meta',
              'claude · completed · 1h',
              'font-size:12px;color:var(--tx3)',
              '12 / 400',
            ) +
            ty(
              'Code, paths',
              '~/code/acme-shop  pnpm test --watch',
              'font:12px var(--mono);font-variant-ligatures:none',
              '12 mono',
            ) +
            ty(
              'Figures',
              '$412.60   61h 20m   1,240',
              'font-size:20px;font-weight:600;font-variant-numeric:tabular-nums',
              'tabular',
            ) +
            '</div>',
        ),
        w(
          460,
          'Отступы кратны четырём; радиусы — от шести у меток до шестнадцати у листа на телефоне.',
          stack(
            [
              '<div class="s13-sp">' +
                [4, 8, 12, 16, 24, 32]
                  .map(
                    (n) =>
                      '<div><i style="width:' + n + 'px"></i>' + n + '</div>',
                  )
                  .join('') +
                '</div>',
              '<div class="s13-rad">' +
                [
                  [6, 'tag'],
                  [7, 'button'],
                  [8, 'field'],
                  [10, 'block'],
                  [14, 'dialog'],
                  [16, 'sheet'],
                ]
                  .map(
                    (r) =>
                      '<div><i style="border-radius:' +
                      r[0] +
                      'px"></i>' +
                      r[0] +
                      ' · ' +
                      r[1] +
                      '</div>',
                  )
                  .join('') +
                '</div>',
            ],
            18,
          ),
        ),
        w(
          300,
          'Высоты, которые повторяются на всех экранах.',
          '<div class="s13-hl"><span>Window title bar</span><span>38</span><span>Page header</span><span>46</span><span>Alert strip</span><span>32</span><span>Button, select</span><span>28</span><span>Field</span><span>32</span><span>Menu item</span><span>30</span><span>Setting row, at least</span><span>44</span><span>Button on a phone</span><span>40</span><span>Phone tab bar</span><span>48</span></div>',
        ),
      ],
    ],
    [
      'Кнопки',
      [
        w(
          760,
          'Четыре вида и шесть состояний. Наведение — только смена тона; фокус — обводка; «занято» держит ширину кнопки.',
          grid(
            6,
            ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled', 'Busy'],
            [
              [
                'Primary',
                b('Continue', 'p'),
                b('Continue', 'p', 'hov'),
                b('Continue', 'p', 'prs'),
                b('Continue', 'p', 'foc'),
                b('Continue', 'p', 'off'),
                busy('Saving…', 'p'),
              ],
              [
                'Secondary',
                b('Check', 's'),
                b('Check', 's', 'hov'),
                b('Check', 's', 'prs'),
                b('Check', 's', 'foc'),
                b('Check', 's', 'off'),
                busy('Checking…', 's'),
              ],
              [
                'Ghost',
                b('Cancel', 'g'),
                b('Cancel', 'g', 'hov'),
                b('Cancel', 'g', 'prs'),
                b('Cancel', 'g', 'foc'),
                b('Cancel', 'g', 'off'),
                busy('Loading…', 'g'),
              ],
              [
                'Danger',
                b('Delete', 'd'),
                b('Delete', 'd', 'hov'),
                b('Delete', 'd', 'prs'),
                b('Delete', 'd', 'foc'),
                b('Delete', 'd', 'off'),
                busy('Deleting…', 'd'),
              ],
            ],
          ),
        ),
        w(
          460,
          'Со значком, только значок, кнопка с выбором действия, кнопка на всю ширину на телефоне.',
          stack(
            [
              '<div class="row" style="gap:10px;flex-wrap:wrap">' +
                btn('New entry', 'p', 'plus') +
                btn('Re-check', 'g', 'refresh-cw') +
                ib('ellipsis') +
                ib('x') +
                '<span class="btn s" style="padding-right:0">Save to memory<span style="width:1px;height:16px;background:var(--line);margin-left:10px"></span><span style="width:26px;display:grid;place-items:center">' +
                ic('chevron-down', 'xs') +
                '</span></span></div>',
              '<div class="row"><span class="btn p w">Pair this device</span></div>',
            ],
            14,
          ),
        ),
      ],
    ],
    [
      'Поля и переключатели',
      [
        w(
          460,
          'Поле: пусто, заполнено, в фокусе, с ошибкой. Строка под ошибку есть заранее.',
          stack([
            '<span class="s11-in ph" style="width:100%;height:32px;font-size:13px">Name</span>',
            '<span class="s11-in" style="width:100%;height:32px;font-size:13px">Review the branch</span>',
            '<span class="s11-in foc" style="width:100%;height:32px;font-size:13px">Review the branch</span>',
            '<div><span class="s11-in err" style="width:100%;height:32px;font-size:13px">0</span><div class="s11-err" style="margin-top:5px">Whole days, from 1 to 3650.</div></div>',
            ta(
              'Keep answers short and say what you verified.\nAsk before deleting anything.',
              2,
            ),
            find('Search settings'),
          ]),
        ),
        w(
          460,
          'Выбор, счётчик, сегменты, переключатель, один из нескольких, галочка.',
          stack(
            [
              '<div class="row" style="gap:12px;flex-wrap:wrap">' +
                sel('Keep for ever') +
                sel('Keep for ever', 0, 'open') +
                step('60') +
                unit('min') +
                '</div>',
              '<div class="row" style="gap:12px;flex-wrap:wrap">' +
                seg(['System', 'Light', 'Dark'], 'Dark') +
                sw(false) +
                sw(true) +
                sw(false, true) +
                '</div>',
              '<div class="row" style="gap:10px 18px;font-size:13px;flex-wrap:wrap;white-space:nowrap"><span class="row"><span class="rad on" style="margin:0"></span>Build with AI</span><span class="row"><span class="rad" style="margin:0"></span>Start empty</span><span class="row">' +
                ck(true) +
                'Extract lessons</span><span class="row">' +
                ck(false) +
                'Tick shown</span></div>',
            ],
            16,
          ),
        ),
        w(
          700,
          'Строка настройки: название, пояснение, контрол. Текст, состояние и кнопка в одной строке стоят на одной линии.',
          blk([
            row(
              'Archived chats',
              'Deleting is permanent.',
              sel('Keep for ever'),
            ),
            row('Keep the Mac awake while agents work', '', sw(true)),
            A.agent(
              'code',
              'codex',
              'codex-cli 0.172.0',
              st('', 'Update available · 0.173.0'),
              { act: btn('Update', 's') },
            ),
          ]),
        ),
      ],
    ],
    [
      'Меню и подсказки',
      [
        w(
          270,
          'Меню: значок, подпись, клавиша или значение справа, выбранный пункт, вложенное меню, недоступный пункт, опасное действие отдельно.',
          menu,
        ),
        w(
          520,
          'Меню кнопки «кто отвечает» в поле нового чата: агенты и команды слева, настройки выбранного агента справа. Все настройки запуска живут здесь, а не в ряд под текстом.',
          M.whoPanel,
        ),
        w(
          300,
          'Подсказка и длинное пояснение по «?».',
          stack(
            [
              '<div><span class="s13-tip">Archive this chat</span></div>',
              '<div class="s11-pop"><b>Agents kept running at once</b>How many idle agents stay loaded. More means a faster next turn and more memory in use.</div>',
            ],
            14,
          ),
        ),
      ],
    ],
    [
      'Окна и листы',
      [
        w(
          440,
          'Вопрос перед необратимым действием: что случится, отмена и действие справа.',
          dlg(
            400,
            'Revoke this link?',
            '<div style="padding:12px 16px 14px;font-size:13px;line-height:1.5;color:var(--tx2)">The shared page is deleted where it was uploaded, and the link stops opening for everyone who has it. This cannot be undone.</div>',
            '<span class="grow"></span>' +
              btn('Cancel', 'g') +
              btn('Revoke', 'd'),
          ),
        ),
        w(
          360,
          'Боковая панель: заголовок, вкладки, содержимое. Выезжает справа, страница под ней не двигается.',
          sideSheet,
        ),
        w(360, 'На телефоне выбор значения — лист снизу.', sheetPhone),
        w(
          460,
          'Уведомление внизу поверх страницы.',
          '<div style="display:flex;justify-content:center;padding:6px 0">' +
            B12.toast(
              'rotate-ccw',
              '6 entries forgotten',
              'Memory · restorable under Forgotten',
              'Undo',
            ) +
            '</div>',
        ),
      ],
    ],
    [
      'Метки, чипы, счётчики',
      [
        w(
          700,
          'Чип выбора, быстрые фильтры, нейтральная метка, предупреждение, счётчик ожидания, клавиша, участник, цвет проекта.',
          stack(
            [
              '<div class="row" style="gap:10px;flex-wrap:wrap"><span class="n-chip h">' +
                ic('bot', 's') +
                'claude <span class="sep">·</span> <span class="mut">default model</span> ' +
                ic('chevron-down', 'xs fa') +
                '</span><span class="n-wchip"><span class="in">in</span><i class="l-gd" style="background:#7ba4d8"></i>Atlas <span style="color:var(--tx3)">·</span> ' +
                ic('git-branch', 's') +
                'main ' +
                ic('chevron-down', 'xs fa') +
                '</span><span class="pick q">Review the branch</span></div>',
              '<div class="row" style="gap:6px;flex-wrap:wrap"><span class="l-q on">All <span class="n">24</span></span><span class="l-q at">Needs you <span class="n">3</span></span><span class="l-q">Working <span class="n">2</span></span><span class="l-q">Done</span></div>',
              '<div class="row" style="gap:10px;flex-wrap:wrap">' +
                tag('Default setup') +
                tag('Automatic') +
                warn('Not approved') +
                '<span class="s11-cnt" style="margin:0">3</span><span class="kbd">⌘K</span><span class="s11-kbd">⌥⌘L</span><span class="av ak-k">P</span><span class="av ak-m">B</span><span class="av ak-t">R</span><span class="row" style="gap:6px;font-size:12.5px"><i class="l-gd" style="background:#7ba4d8"></i>Atlas</span></div>',
            ],
            14,
          ),
        ),
      ],
    ],
    [
      'Движение',
      [
        w(
          700,
          'Три длительности и одна кривая. Движется только то, что появляется или меняет состояние; ничего не крутится, кроме значка «занято».',
          '<div class="s13-mo"><span class="t">motion-fast</span><span class="t">120 ms</span><span class="u">Тон при наведении, переключатель, галочка, смена подписи кнопки.</span><span class="t">motion-base</span><span class="t">160–180 ms</span><span class="u">Появление уведомления и подсказки, полоса предупреждения, раскрытие строки.</span><span class="t">motion-panel</span><span class="t">200–220 ms</span><span class="u">Боковая панель, лист снизу, окно.</span><span class="t">ease-standard</span><span class="t">.2, 0, 0, 1</span><span class="u">Быстрый старт и мягкая остановка; уход — на треть быстрее появления.</span><span class="t">reduced motion</span><span class="t">120 ms</span><span class="u">Если в macOS включено «Уменьшить движение» — только плавное проявление, без сдвигов.</span></div>',
        ),
        w(
          700,
          'Живые примеры: нажмите Play. Страница под полосой сдвигается один раз и плавно; панель и уведомление её не двигают.',
          '<div class="s13-demo">' +
            demo(
              'd-sw',
              'Переключатель',
              '120 ms',
              '<span class="s13-d-sw"></span>',
            ) +
            demo(
              'd-tint',
              'Наведение на строку',
              '120 ms',
              '<span class="s13-d-tint">Fix checkout totals</span>',
            ) +
            demo(
              'd-strip',
              'Полоса предупреждения',
              '180 ms',
              '<span class="s13-d-strip">Only 6.1 GB free on the disk</span><span class="s13-d-page"></span>',
            ) +
            demo(
              'd-row',
              'Раскрытие строки',
              '180 ms',
              '<div class="s13-d-rows"><div class="r"></div><div class="x"><div><i></i></div></div><div class="r"></div></div>',
            ) +
            demo(
              'd-panel',
              'Боковая панель',
              '200 ms',
              '<span class="s13-d-panel">Inspector</span>',
            ) +
            demo(
              'd-toast',
              'Уведомление',
              '160 ms',
              '<span class="s13-d-toast">6 entries forgotten</span>',
            ) +
            '</div>',
        ),
      ],
    ],
  ];
  const specs = g
    .map(
      (x) =>
        '<h3 class="sph">' +
        x[0] +
        '</h3><div class="spx">' +
        x[1].join('') +
        '</div>',
    )
    .join('');
  const sum = [
    [
      'Направление',
      'A · Calm: рейка 64px с подписями, пять вкладок на телефоне, плотная сетка 13/14px, палитра Ink.',
    ],
    [
      'Список и новый чат',
      'Порядок списка задаёт пользователь, есть быстрые фильтры. В поле нового чата — строка «где» над полем и одна кнопка «кто отвечает»; все настройки запуска в её меню.',
    ],
    [
      'Открытый тред',
      'Четыре значка и меню в шапке, участники — аватары в шапке, на планшете список сворачивается.',
    ],
    [
      'Карточки',
      'После ответа карточка становится строкой; вызовы команды — строки одного блока; аргументы инструмента и события — строками.',
    ],
    [
      'Панели и окна',
      'Один инспектор с пятью вкладками; поиск — строка в шапке; процессы — во вкладке Agents.',
    ],
    [
      'Command center',
      'Холст остаётся; блок проекта — спокойная панель; раскрытая карточка — только чат.',
    ],
    [
      'Teams',
      'Библиотека карточками, участники строками, лист участника из четырёх вкладок, стадии строками.',
    ],
    [
      'Tasks',
      'Компактная карточка, панель задачи сбоку, новая задача устроена как новый чат, приёмная колонка autopilot помечена меткой.',
    ],
    [
      'Projects',
      'Галерея карточками; страница проекта из трёх вкладок; сводка одной строкой.',
    ],
    [
      'Knowledge',
      'Список и документ на одном экране; история и проверка записи агента — на самом документе.',
    ],
    [
      'Stats',
      'Четыре главные цифры с ходом по дням; нажатая выбирает график; «куда ушло» — один список.',
    ],
    [
      'Settings',
      'Тринадцать разделов в четырёх группах, поиск по настройкам, группа — одна колонка, Memory из четырёх вкладок.',
    ],
    [
      'Служебные экраны',
      'Первый запуск как страницы приложения; полоса предупреждений всегда одна строка; обновление словами; «What’s new» — окно по центру; уведомления в одном месте.',
    ],
  ];
  const plan = [
    [
      '0',
      'Основа',
      'Цвета и размеры в файлах тем, цвет для смысла, движение; кнопка, поле, выбор, переключатель, меню, окно, чип, подсказка — каждая со страницей в каталоге компонентов. Экраны уже перекрашиваются.',
    ],
    [
      '1',
      'Каркас',
      'Заголовок окна, рейка, вкладки телефона, общий скелет страницы, полоса предупреждений, уведомления.',
    ],
    ['2', 'Chats', 'Список, новый чат, тред, карточки, инспектор.'],
    ['3', 'Command center', 'Блоки проектов, карточки тредов, менеджер.'],
    [
      '4',
      'Teams, Tasks, Projects',
      'Библиотека и страница команды, доска и панель задачи, галерея и страница проекта.',
    ],
    ['5', 'Knowledge и Stats', 'Список с документом; цифры, график, разрезы.'],
    ['6', 'Settings', 'Тринадцать разделов, поиск по настройкам.'],
    [
      '7',
      'Служебные экраны',
      'Запуск, первый запуск, подключение устройства, обновление, «What’s new».',
    ],
  ];
  return [
    pageHead('Редизайн Geniro — шаг 13', css13),
    '<div class="eyebrow">Редизайн Geniro · шаг 13 из 13</div>',
    '<h1>Дизайн-система и итог</h1>',
    '<p class="lead">Два ваших замечания к шагу 12 разобраны первыми: поле нового чата и «больше цвета». Затем — лист дизайн-системы, из которого собраны все экраны, и итог: что решено и в каком порядке это делать.</p>',
    themeBar,
    '<section style="margin-top:8px"><h2>1. Поле нового чата</h2><p class="lead">На экране шага 12 было нарисовано старое поле с пятью кнопками в ряд — это моя ошибка в рисунке, решение не менялось. Как решено на шаге 1: над полем одна строка «где», в поле одна кнопка «кто отвечает». Модель, усилие, разрешения и профиль — в её меню. Страница шага 12 исправлена.</p><div class="two">',
    figc(
      1280,
      800,
      B.S.desk(pal, th),
      'Новый чат: меню кнопки «claude · default model» открыто. В списке чатов состояния различаются цветом значка.',
    ),
    '</div></section>',
    '<section><h2>2. Больше цвета</h2><p class="lead">Вы правы: в выбранной палитре виды и состояния отличались только значком. Ниже один и тот же набор — окно «What’s new», список чатов, записи памяти и элементы управления — в трёх вариантах. Цвета не подобраны на глаз, а посчитаны: голубой, зелёный и фиолетовый различимы и при нарушениях цветового зрения, и ни один не спорит с карамелью «нужно внимание» и с красным «сбой».</p>',
    '<div class="spx">',
    w(1380, lvCap[1], B.board(2)),
    w(1380, lvCap[0], B.board(1)),
    w(1380, lvCap[2], B.board(3)),
    '</div>',
    '<p class="lead" style="margin-top:14px">Попутно расчёт показал слабое место прежней палитры: приглушённый красный «сбой» был слишком близок к карамели «нужно внимание». В новых вариантах «сбой» — малиновый, и эти два цвета расходятся вдвое сильнее.</p>',
    '<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">',
    figc(
      834,
      1112,
      B.S.tab(pal, th),
      'Планшет: Settings → What’s new, виды изменений цветом',
      'tabf',
    ),
    figc(390, 844, B.S.pChats(pal, th), 'Телефон: состояния чатов'),
    figc(390, 844, B.S.pMem(pal, th), 'Телефон: типы записей памяти'),
    '</div></section>',
    '<section><h2>3. Всё на одной линии</h2><p class="lead">Ещё одно ваше замечание: состояние «Not signed in» стояло на четыре пикселя выше кнопки в той же строке. Причина найдена и исправлена на страницах шагов 11 и 12. Теперь каждая страница проходит автоматическую проверку: в любой строке центры текста, значка, состояния и кнопки должны совпадать с точностью до пикселя. Это становится правилом и для самого приложения.</p></section>',
    '<section><h2>Лист дизайн-системы</h2><p class="lead">Из этих частей собраны все экраны шагов 1–12. Каждый фрагмент — в натуральную величину, в рекомендованном варианте цвета.</p>',
    specs,
    '</section>',
    '<section><h2>Итог: что решено</h2><div class="s13-sum">' +
      sum
        .map((r) => '<div class="k">' + r[0] + '</div><div>' + r[1] + '</div>')
        .join('') +
      '</div>',
    '<h3 style="margin-top:26px">Четыре ваших правила на весь редизайн</h3><ol class="s13-chk"><li>Цветная метка никогда не повторяет скруглённый угол.</li><li>Всё плавно, ничего не прыгает: место под появляющееся отведено заранее.</li><li>То, что различается по смыслу, различается и цветом, а не только значком.</li><li>Всё, что стоит в одной строке, стоит на одной линии.</li></ol>',
    '<h3 style="margin-top:26px">Что в редизайне новое, а не перерисованное</h3><ul class="s13-chk"><li>Поиск по настройкам.</li><li>Логотип на экране подключения устройства.</li><li>«Copy details» у ошибки запуска и сбоя экрана.</li><li>«Open Storage» у предупреждения о диске.</li><li>Тексты первого запуска без слова «graph».</li></ul></section>',
    '<section><h2>Как это делать</h2><p class="lead">Предлагаю восемь частей, каждая — отдельный pull request: с проверкой сборки и тестов, снимками на десктопе и телефоне, обновлением README и записью в «What’s new». После каждой части приложение остаётся рабочим.</p><div class="s13-plan">' +
      plan
        .map(
          (r) =>
            '<div class="n">' +
            r[0] +
            '</div><div class="t">' +
            r[1] +
            '</div><div class="d">' +
            r[2] +
            '</div>',
        )
        .join('') +
      '</div>',
    '<h3 style="margin-top:26px">Что нужно сверить с кодом по ходу</h3><ul class="s13-chk"><li>Состояния, которых не было на стенде, нарисованы по коду компонентов: плагины, опубликованные страницы, подключённые устройства, модель поиска, полосы предупреждений, обновление.</li><li>Как экраны выглядят сейчас на телефоне и планшете, на стенде не снято; при реализации каждая часть проверяется на телефонной ширине.</li><li>Три допущения из Settings: кнопка Install у неустановленного агента, строка «Documents → Open Knowledge», дата подключения устройства.</li></ul></section>',
    '<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 13 принят» в чате или напишите, что поправить. После этого я начну с части 0.</p><div class="qs"><div>',
    '<fieldset class="q"><legend>1. Сколько цвета</legend>' +
      optc(
        'ds-colour',
        'meaning',
        'Ink и цвет для смысла',
        'Виды, типы и состояния цветом; кнопки нейтральные.',
        true,
      ) +
      optc(
        'ds-colour',
        'accent',
        'То же и голубой акцент',
        'Основная кнопка, выбранный раздел, переключатель и фокус — голубые.',
      ) +
      optc(
        'ds-colour',
        'ink',
        'Оставить Ink как было',
        'Цвет только у «нужно внимание», «готово» и «сбой».',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>2. Что делать с нынешними темами</legend>' +
      optc(
        'ds-themes',
        'replace',
        'Заменить Light и Dark новыми',
        'Прежний карамельный вид уходит. Иначе каждый экран пришлось бы проверять в четырёх темах.',
        true,
      ) +
      optc(
        'ds-themes',
        'add',
        'Добавить новые рядом со старыми',
        'В настройках станет четыре темы; старые будут выглядеть в новой вёрстке непроверенно.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>3. Шрифт</legend>' +
      optc(
        'ds-font',
        'system',
        'Системный, как сейчас',
        'На Mac это SF Pro; ничего не добавляется в приложение.',
        true,
      ) +
      optc(
        'ds-font',
        'inter',
        'Inter, вложенный в приложение',
        'Одинаковый вид на Mac и на телефоне; файлы шрифта поедут в сборке.',
      ) +
      '</fieldset>',
    '</div><div>',
    '<fieldset class="q"><legend>4. Как выпускать</legend>' +
      optc(
        'impl-plan',
        'phases',
        'Восемь частей, по pull request на каждую',
        'Каждую часть можно посмотреть и принять отдельно.',
        true,
      ) +
      optc(
        'impl-plan',
        'one',
        'Одним большим pull request',
        'Всё появляется разом; проверять и откатывать труднее.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>5. С какого экрана начать после основы и каркаса</legend>' +
      optc(
        'impl-first',
        'chats',
        'Chats',
        'Самый используемый экран; раньше увидите результат.',
        true,
      ) +
      optc(
        'impl-first',
        'settings',
        'Settings',
        'Самый простой экран; меньше риска на первом шаге.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>6. Что поправить</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 13" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>',
    '</div></div></section>',
    pageFoot().replace(
      '</body>',
      () =>
        '<script>document.addEventListener("click",function(e){var b=e.target.closest("[data-play]");if(!b)return;var t=document.getElementById(b.getAttribute("data-play"));if(t)t.classList.toggle("on");});</scr' +
        'ipt></body>',
    ),
  ].join('\n');
};
fs.writeFileSync(
  path.join(__dirname, '..', 'step-13-design-system.html'),
  page(process.argv[3] || 'ink', process.argv[4] || 'dark'),
);
if (process.argv[2]) {
  if (process.argv[5]) CUR = process.argv[5];
  const out = page(process.argv[3] || 'ink', process.argv[4] || 'dark');
  fs.writeFileSync(process.argv[2], out);
  console.log(JSON.stringify({ bytes: out.length }));
}
