const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const A = require('./step11-a.cjs');
const B = require('./step11-b.cjs');
const {
  ic,
  btn,
  figc,
  optc,
  wrapper,
  desk,
  tablet,
  phone,
  phoneTabs,
  pBack,
  pageHead,
  pageFoot,
  themeBar,
  tabsP,
} = L;
const { row, grp, blk, sw, sel, step, unit, seg, st, inp, tag, find, ent, ib } =
  A;
const { nav, navFound, pList } = B;
let CUR = path.join(__dirname, '..', 'shots', 'current-step-11');
const css11 =
  fs.readFileSync(path.join(__dirname, 'step11.css'), 'utf8') +
  '.mk.tab .s11-sr{grid-template-columns:minmax(0,1fr) 64px 58px 104px;column-gap:10px}.ap-pg2 .ptabs .ins-tab{padding:0 10px}';
const a = A.agents(),
  ins = A.instructions(),
  gen = A.general(),
  fa = A.fast(),
  pl = A.plugins(),
  mem = A.memory();
const kn = B.knowledge(),
  se = B.search(),
  rem = B.remote(),
  sh = B.sharing(),
  sy = B.sysan(),
  sto = B.storage(),
  cl = B.changelog();
const saved = (t, icon) =>
  '<span class="saved">' +
  ic(icon || 'check', 'xs') +
  (t || 'Saved') +
  '</span>';
const main = (title, body, o) => {
  o = o || {};
  return (
    '<div class="pg-main"><div class="pg-hd"><div' +
    (o.pad ? ' style="padding:0 18px"' : '') +
    '><span class="crumb">' +
    title +
    '</span>' +
    saved() +
    '<span class="grow"></span>' +
    (o.right || '') +
    '</div></div><div class="s11-bd"' +
    (o.pad ? ' style="padding:16px 18px 0"' : '') +
    '>' +
    body +
    '</div></div>'
  );
};
const col = (parts, gap) =>
  '<div class="s11-col"' +
  (gap ? ' style="gap:' + gap + 'px"' : '') +
  '>' +
  parts.join('') +
  '</div>';
const pg = (body, pt) =>
  '<div class="ap-pg2" style="gap:16px;padding-top:' +
  (pt || 12) +
  'px">' +
  body +
  '</div>';
const memTabsP = (on) =>
  tabsP(on, [['Entries', 42], ['Waiting', 3], ['Lessons'], ['Settings']]);
const entP = (title, text, meta, cls) =>
  '<div class="s11-e ' +
  (cls || '') +
  '" style="flex-direction:column;gap:9px"><div class="bd"><div class="t" style="white-space:normal">' +
  title +
  '</div><div class="x">' +
  text +
  '</div><div class="m">' +
  meta +
  '</div></div><div class="a">' +
  btn('Approve', 's') +
  btn('Forget', 'g') +
  '<span class="grow"></span>' +
  ib('pencil') +
  '</div></div>';
const runP = grp('Kept running', '', [
  row('Keep an idle agent running for', '', step('60') + unit('min')),
  row(
    'Agents kept running at once',
    'Automatic · up to ≈ 16 GB of this Mac’s 128 GB.',
    step('16'),
  ),
  row('Keep the Mac awake while agents work', '', sw(true)),
]);
const sheet =
  '<div class="s11-dim"></div><div class="s11-sheet"><i class="grab"></i><div class="ttl">Archived chats</div>' +
  [
    ['Keep for ever', 1],
    ['Delete after a day'],
    ['Delete after a week'],
    ['Delete after 30 days'],
    ['Delete after 90 days'],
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
  '</div>';
const S = {
  deskA: (pal, th) =>
    desk(
      pal,
      th,
      'Settings, десктоп: раздел Agents',
      'settings',
      nav('Agents') + main('Agents', a.lead + a.list + a.running + a.start),
    ),
  deskB: (pal, th) =>
    desk(
      pal,
      th,
      'Settings, десктоп: раздел Memory, вкладка Entries',
      'settings',
      nav('Memory') +
        main(
          'Memory',
          mem.lead +
            mem.tabs('Entries') +
            mem.bar +
            mem.filt +
            mem.entries +
            mem.sum,
        ),
    ),
  tab: (pal, th) =>
    tablet(
      pal,
      th,
      'Settings, планшет: раздел Storage',
      'settings',
      nav('Storage', { w: 208 }) +
        main('Storage', sto.lead + sto.total + sto.chats + sto.app, {
          pad: true,
        }),
    ),
  pA: (pal, th) =>
    phone(
      pal,
      th,
      'Settings, телефон: список разделов',
      pBack('Settings', '', '') +
        pg(find('Search settings') + pList(), 10) +
        phoneTabs('More'),
    ),
  pB: (pal, th) =>
    phone(
      pal,
      th,
      'Settings, телефон: раздел Agents',
      pBack('Agents', 'Settings', '') +
        pg(a.listShort + runP + a.start) +
        phoneTabs('More'),
    ),
  pC: (pal, th) =>
    phone(
      pal,
      th,
      'Settings, телефон: раздел General',
      pBack('General', 'Settings', '') +
        pg(gen.look + gen.notif + gen.transcript + gen.archive) +
        phoneTabs('More'),
    ),
  pD: (pal, th) =>
    phone(
      pal,
      th,
      'Settings, телефон: Memory, ждут проверки',
      pBack('Memory', 'Settings', '') +
        pg(
          memTabsP('Waiting') +
            '<div class="s11-tb">' +
            seg(['Entries 2', 'Lessons 1'], 'Entries 2') +
            '</div>' +
            blk([
              entP(
                'Checkout totals are rounded per line',
                'Totals round each line before summing; a test that sums first is off by a cent.',
                tag('Project') +
                  '<span>acme-shop</span><span>codex · 2 h ago</span>',
              ),
              entP(
                'Prefer the staging preview for screenshots',
                'Local builds miss the CDN fonts, so a screenshot from localhost shows fallback type.',
                tag('Feedback') +
                  '<span>Global</span><span>claude · yesterday</span>',
              ),
            ]),
        ) +
        phoneTabs('More'),
    ),
  pE: (pal, th) =>
    phone(
      pal,
      th,
      'Settings, телефон: What’s new',
      pBack('What’s new', 'Settings', '') +
        pg(cl.barPhone + cl.meta + cl.short) +
        phoneTabs('More'),
    ),
  pF: (pal, th) =>
    phone(
      pal,
      th,
      'Settings, телефон: выбор значения в листе снизу',
      pBack('General', 'Settings', '') +
        '<div style="position:relative;flex:1;min-height:0;display:flex;flex-direction:column">' +
        pg(gen.look + gen.notif + gen.transcript + gen.archive) +
        sheet +
        '</div>',
    ),
};
const hdStrip = (inner) =>
  '<div class="pg-hd" style="background:var(--bg2);border-bottom:0;border-radius:8px"><div style="padding:0 14px 0 16px">' +
  inner +
  '</div></div>';
const specs = (pal, th) => {
  const w = wrapper(pal, th);
  const pop =
    '<div class="s11-pop"><b>Agents kept running at once</b>How many idle agents stay loaded. More means a faster next turn and more memory in use; Automatic picks the number from this Mac’s memory.</div>';
  const g = [
    [
      'Список разделов',
      [
        w(
          268,
          'Рекомендую: четыре группы по смыслу, тринадцать разделов. Счётчик — только там, где что-то ждёт вас.',
          nav('Memory', { solo: true, w: 236 }),
        ),
        w(
          268,
          'Как сейчас: одиннадцать разделов одним списком, без поиска.',
          nav('General', { solo: true, flat: true, w: 236, search: false }),
        ),
        w(
          332,
          'Поиск по настройкам: находит настройку и говорит, в каком она разделе.',
          navFound(),
        ),
      ],
    ],
    [
      'Строка настройки и её контролы',
      [
        w(
          700,
          'Одна анатомия на все разделы: название, пояснение в одну-две строки, контрол справа. Переключатель, выбор, счётчик, сегменты, поле, кнопка.',
          col([
            blk([
              row('Keep the Mac awake while agents work', '', sw(true)),
              row(
                'Attach a debugger to the daemon',
                'Off by default.',
                sw(false),
              ),
              row(
                'Search by meaning',
                'Needs macOS 14 or later.',
                sw(false, true),
              ),
              row(
                'Archived chats',
                'Deleting is permanent.',
                sel('Keep for ever'),
              ),
              row(
                'Keep an idle agent running for',
                '',
                step('60') + unit('min'),
              ),
              row('Theme', '', seg(['System', 'Light', 'Dark'], 'Dark')),
              row(
                'Reply language',
                'Empty lets the agent choose.',
                inp('Russian', 150),
              ),
              row(
                'Delivery',
                '',
                btn('macOS settings', 'g', 'external-link') +
                  btn('Send a test', 's'),
              ),
            ]),
          ]),
        ),
        w(
          330,
          '«?» у названия открывает длинное пояснение; строка от этого не меняет высоту.',
          pop,
        ),
        w(
          250,
          'Выбор открыт: то же меню, что и везде.',
          '<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start">' +
            sel('Keep for ever', 0, 'open') +
            '<div class="mn" style="width:218px"><div class="mn-i on">Keep for ever<span class="r">' +
            ic('check', 's') +
            '</span></div><div class="mn-i">Delete after a day</div><div class="mn-i">Delete after a week</div><div class="mn-i">Delete after 30 days</div><div class="mn-i">Delete after 90 days</div><div class="mn-i">Delete after a year</div></div></div>',
        ),
        w(
          520,
          'Сохранение — в шапке, всегда на одном месте: сохранено, сохраняется, не сохранилось.',
          '<div style="display:flex;flex-direction:column;gap:8px">' +
            hdStrip('<span class="crumb">General</span>' + saved()) +
            hdStrip(
              '<span class="crumb">General</span>' +
                saved('Saving…', 'loader-circle'),
            ) +
            hdStrip(
              '<span class="crumb">General</span><span class="saved" style="color:var(--att)">' +
                ic('triangle-alert', 'xs') +
                'Not saved — the settings file is read-only</span><span class="grow"></span>' +
                btn('Retry', 's'),
            ) +
            '</div>',
        ),
        w(
          420,
          'Поле: обычное, в фокусе, с ошибкой. Текст ошибки — под полем, место под него есть заранее.',
          '<div style="display:flex;flex-direction:column;gap:10px"><span class="s11-in" style="width:100%;height:32px;font-size:13px">Russian</span><span class="s11-in foc" style="width:100%;height:32px;font-size:13px">Russian</span><div><span class="s11-in err" style="width:100%;height:32px;font-size:13px">0</span><div class="s11-err" style="margin-top:5px">Whole days, from 1 to 3650.</div></div></div>',
        ),
      ],
    ],
    [
      'Agents',
      [
        w(
          700,
          'Раздел целиком: агент раскрыт — его конфигурации, вход в новую, добавление папки.',
          col([a.lead, a.list, a.running, a.start]),
        ),
        w(
          700,
          'Состояния агента: готов, есть обновление, обновляется, не выполнен вход, не установлен, проверка. Высота строки одна и та же, место под кнопку есть всегда.',
          a.states,
        ),
      ],
    ],
    [
      'Instructions',
      [
        w(
          700,
          'Новый раздел из двух групп General: слова для всех агентов и постоянные инструкции Command center.',
          col([ins.lead, ins.custom, ins.cc]),
        ),
      ],
    ],
    [
      'General',
      [
        w(
          700,
          'То, что осталось в General: вид, уведомления, лента, архив.',
          col([gen.lead, gen.look, gen.notif, gen.transcript, gen.archive]),
        ),
        w(
          700,
          'Обновления: все состояния строки Status, и диагностика.',
          col([gen.updates, gen.updStates, gen.diag]),
        ),
      ],
    ],
    [
      'Fast actions',
      [
        w(
          700,
          'Список действий; у третьего нажато удаление — подтверждение встаёт на место значков, строка не сдвигается.',
          col([fa.lead, fa.list]),
        ),
        w(420, 'Новое действие: имя и текст, счётчики длины.', fa.editor),
        w(420, 'Ошибка: имя не задано.', fa.editorErr),
        w(420, 'Пусто.', fa.empty),
        w(520, 'Где они появляются: кнопки под полем сообщения.', fa.composer),
      ],
    ],
    [
      'Plugins',
      [
        w(
          700,
          'Плагины: включён, упал при запуске, выключен, не одобрен, изменён после одобрения, файл не читается.',
          col([pl.lead, pl.list]),
        ),
        w(262, 'Меню плагина.', pl.menu),
        w(452, 'Папки, в которых плагин показывается.', pl.folders),
        w(420, 'Пусто.', pl.empty),
      ],
    ],
    [
      'Memory',
      [
        w(
          700,
          'Entries: список записей прямо в разделе — поиск, три списка, тип и область.',
          col(
            [
              mem.lead,
              mem.tabs('Entries'),
              mem.bar,
              mem.filt,
              mem.entries,
              mem.sum,
            ],
            14,
          ),
        ),
        w(
          700,
          'Waiting for review: записи и уроки, которые ждут вашего решения.',
          col(
            [
              mem.tabs('Waiting for review'),
              mem.waitSeg,
              mem.waiting,
              '<div class="s11-tb">' +
                seg(['Entries 2', 'Lessons 1'], 'Lessons 1') +
                '</div>',
              mem.waitLessons,
            ],
            14,
          ),
        ),
        w(420, 'Нечего проверять.', mem.waitEmpty),
        w(
          700,
          'Lessons: когда искать уроки, какой моделью, сколько это стоило, история.',
          col([mem.tabs('Lessons'), mem.lessons, mem.history], 16),
        ),
        w(
          700,
          'Settings: общая память, заметки агентов, уборка, импорт и экспорт.',
          col([mem.tabs('Settings'), mem.settings, mem.clean, mem.io], 16),
        ),
      ],
    ],
    [
      'Knowledge',
      [
        w(
          700,
          'Две настройки и переход к самим документам.',
          col([kn.lead, kn.main, kn.link]),
        ),
      ],
    ],
    [
      'Search',
      [
        w(
          700,
          'Поиск по смыслу включён, модель готова.',
          col([se.lead, se.main, se.model]),
        ),
        w(
          700,
          'Состояния: выключен, загрузка модели, проверка, индексация, загрузка оборвалась, есть новая модель, macOS ниже 14-й версии. Полоса хода — внутри строки, высота не меняется.',
          se.states,
        ),
        w(700, 'Свой период в днях.', se.custom),
      ],
    ],
    [
      'Remote access',
      [
        w(700, 'Выключено: одна строка.', col([rem.lead, rem.off])),
        w(
          700,
          'Включено: адреса и QR, код для новых устройств, подключённые устройства, выход в интернет.',
          col([rem.on, rem.open, rem.code, rem.devices, rem.pub]),
        ),
        w(
          700,
          'Публичный адрес открыт; туннель запускается; устройств ещё нет.',
          col([rem.pubOn, rem.pubBusy, rem.noDevices]),
        ),
      ],
    ],
    [
      'Sharing',
      [
        w(
          700,
          'Места для публикации с состоянием входа, срок жизни ссылок, опубликованные страницы.',
          col([sh.lead, sh.agents, sh.places, sh.expiry, sh.shared]),
        ),
        w(492, 'Новое место.', sh.addDlg),
        w(432, 'Отзыв ссылки — всегда с вопросом.', sh.revokeDlg),
        w(
          700,
          'Мест ещё нет; ничего не опубликовано.',
          col([sh.placesEmpty, sh.sharedEmpty]),
        ),
      ],
    ],
    [
      'System analysis',
      [
        w(
          700,
          'Запуск анализа и прошлые отчёты.',
          col([sy.lead, sy.run, sy.past]),
        ),
        w(
          700,
          'Анализ идёт; анализировать нечего; отчётов ещё нет.',
          col([sy.working, sy.none, sy.pastEmpty]),
        ),
        w(
          532,
          'Треды периода: что в них найдено и насколько сильно.',
          sy.threads,
        ),
      ],
    ],
    [
      'Storage',
      [
        w(
          700,
          'Сколько занято и чем. Полосы в одном масштабе, справа — место под действие, даже когда его нет.',
          col([sto.lead, sto.total, sto.chats, sto.app]),
        ),
        w(700, 'Идёт измерение: строки той же высоты.', sto.measuring),
        w(452, 'Сжатие базы — с вопросом.', sto.compact),
        w(452, 'Удаление архива — с выбором срока и вопросом.', sto.delArch),
      ],
    ],
    [
      'What’s new',
      [
        w(
          700,
          'Версии без карточек; вид изменения — значок и слово. Черта отделяет то, что вы уже видели.',
          col([cl.lead, cl.bar, cl.meta, cl.list], 14),
        ),
        w(222, 'Фильтр по виду изменения.', cl.kinds),
        w(420, 'Ничего не найдено.', cl.none),
      ],
    ],
  ];
  return g
    .map(
      (x) =>
        '<h3 class="sph">' +
        x[0] +
        '</h3><div class="spx">' +
        x[1].join('') +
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
    pageHead('Редизайн Geniro — шаг 11', css11),
    '<div class="eyebrow">Редизайн Geniro · шаг 11 из 13</div>',
    '<h1>Settings</h1>',
    '<p class="lead">Все настройки остаются, меняется порядок: один список разделов, одна колонка, одна анатомия строки. Самый длинный раздел, General, предлагаю разделить на три.</p>',
    themeBar,
    '<section style="margin-top:8px"><h2>Экраны</h2><div class="two">',
    figc(
      1280,
      800,
      S.deskA(pal, th),
      'Десктоп 1280 × 800: раздел Agents. Агент claude раскрыт, у codex есть обновление. Данные синтетические.',
    ),
    figc(
      1280,
      800,
      S.deskB(pal, th),
      'Десктоп: раздел Memory, вкладка Entries — список записей прямо на странице.',
    ),
    '</div><div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">',
    figc(834, 1112, S.tab(pal, th), 'Планшет: раздел Storage', 'tabf'),
    figc(390, 844, S.pA(pal, th), 'Телефон: список разделов (из More)'),
    figc(390, 844, S.pB(pal, th), 'Телефон: Agents; у codex не выполнен вход'),
    '</div><div class="ph3">',
    figc(390, 844, S.pC(pal, th), 'Телефон: General'),
    figc(390, 844, S.pD(pal, th), 'Телефон: Memory, ждут проверки'),
    figc(390, 844, S.pE(pal, th), 'Телефон: What’s new'),
    '</div><div class="ph3">',
    figc(390, 844, S.pF(pal, th), 'Телефон: значение выбирается в листе снизу'),
    '</div></section>',
    '<section><h2>Что остаётся и что меняется</h2><div class="rule">',
    '<div><h3>Остаётся</h3><ul><li>Все настройки, их названия и пояснения; у каждой есть «?».</li><li>Изменения сохраняются сами.</li><li>Каждое удаление спрашивает ещё раз.</li><li>Состояния агентов, мест публикации, модели поиска и обновлений — те же.</li><li>What’s new открывается на том, чего вы ещё не видели.</li></ul></div>',
    '<div><h3>Меняется</h3><ul><li>Три колонки навигации становятся двумя: рейка и список разделов, сгруппированный по смыслу, с поиском.</li><li>Группа — одна колонка шириной 680: заголовок, под ним блок строк без рамок. Сейчас заголовок с плашкой-иконкой занимает треть ширины слева.</li><li>General из десяти групп делится на Agents, Instructions и General.</li><li>Шапка раздела — те же 46 пикселей, что на всех страницах; «Saved» стоит в ней на одном месте.</li><li>Переключатели нейтральные. Карамель — только «нужно ваше действие»: не выполнен вход, загрузка оборвалась, ждёт проверки; рисуется короткой прямой чертой у края строки.</li><li>Memory — четыре вкладки; список записей на странице, а не в отдельном окне.</li><li>Storage — строки с полосой в одном масштабе вместо цветной полосы.</li><li>What’s new — без карточек, виды изменений нейтральным цветом.</li><li>Ничего не прыгает: высота строки не зависит от состояния, место под кнопку и под текст ошибки есть заранее, агент раскрывается плавно.</li></ul></div>',
    '</div></section>',
    '<section><h2>Все элементы и состояния</h2><p class="lead">Каждый раздел — в натуральную величину, колонкой той же ширины, что в приложении.</p>',
    specs(pal, th),
    '</section>',
    '<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 11 принят» в чате или напишите, что поправить.</p><div class="qs"><div>',
    '<fieldset class="q"><legend>1. Состав разделов</legend>' +
      optc(
        'set-sections',
        'split',
        'General делится на три: Agents, Instructions, General',
        'Всего тринадцать разделов; агенты и их вход — первым пунктом.',
        true,
      ) +
      optc(
        'set-sections',
        'keep',
        'Одиннадцать, как сейчас',
        'General остаётся одним длинным разделом.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>2. Список разделов</legend>' +
      optc(
        'set-nav',
        'grouped',
        'Четыре группы по смыслу',
        'Agents · What agents know · Access · App.',
        true,
      ) +
      optc('set-nav', 'flat', 'Один плоский список', 'Как сейчас.') +
      '</fieldset>',
    '<fieldset class="q"><legend>3. Поиск по настройкам</legend>' +
      optc(
        'set-search',
        'yes',
        'Добавить',
        'Это новая возможность, а не только перерисовка.',
        true,
      ) +
      optc('set-search', 'no', 'Не добавлять', '') +
      '</fieldset>',
    '<fieldset class="q"><legend>4. Вид группы</legend>' +
      optc(
        'set-group',
        'column',
        'Одна колонка: заголовок над блоком строк',
        '',
        true,
      ) +
      optc(
        'set-group',
        'side',
        'Заголовок слева, строки в рамке справа',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '</div><div>',
    '<fieldset class="q"><legend>5. Memory</legend>' +
      optc(
        'set-memory',
        'tabs',
        'Вкладки: Entries, Waiting for review, Lessons, Settings',
        'Список записей прямо в разделе.',
        true,
      ) +
      optc(
        'set-memory',
        'long',
        'Одна длинная страница',
        'Как сейчас; список записей открывается в окне.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>6. Storage</legend>' +
      optc(
        'set-storage',
        'rows',
        'Строки с полосой в одном масштабе',
        '',
        true,
      ) +
      optc(
        'set-storage',
        'stacked',
        'Одна составная цветная полоса и список',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>7. What’s new</legend>' +
      optc(
        'set-changelog',
        'plain',
        'Без карточек, виды изменений нейтральным цветом',
        '',
        true,
      ) +
      optc(
        'set-changelog',
        'cards',
        'Карточка на версию, цветные метки',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>8. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 11" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>',
    '</div></div></section>',
    '<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p><div class="shots5" style="grid-template-columns:repeat(3,minmax(0,1fr))">',
    img(
      'd-general.png',
      'Сейчас: General',
      'General: три колонки навигации, группа — заголовок слева и рамка справа',
    ),
    img('d-memory.png', 'Сейчас: Memory', 'Memory: одна длинная страница'),
    img('d-storage.png', 'Сейчас: Storage', 'Storage'),
    img('d-sharing.png', 'Сейчас: Sharing', 'Sharing'),
    img('d-search.png', 'Сейчас: Search', 'Search'),
    img(
      'd-changelog.png',
      'Сейчас: What’s new',
      'What’s new: карточка на версию',
    ),
    '</div></section>',
    '<section><h2>Дальше</h2><p class="lead">Шаг 12 — служебные экраны: первый запуск, обновления, уведомления, полосы предупреждений.</p></section>',
    pageFoot(),
  ].join('\n');
fs.writeFileSync(
  path.join(__dirname, '..', 'step-11-settings.html'),
  page(process.argv[3] || 'ink', process.argv[4] || 'dark'),
);
if (process.argv[2]) {
  if (process.argv[5]) CUR = process.argv[5];
  const out = page(process.argv[3] || 'ink', process.argv[4] || 'dark');
  fs.writeFileSync(process.argv[2], out);
  console.log(JSON.stringify({ bytes: out.length }));
}
