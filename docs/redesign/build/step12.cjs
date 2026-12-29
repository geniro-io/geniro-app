const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const A = require('./step11-a.cjs');
const F = require('./step12-a.cjs');
const {
  ic,
  btn,
  figc,
  optc,
  wrapper,
  phone,
  pBack,
  pageHead,
  pageFoot,
  themeBar,
} = L;
const { row, blk, sw, st } = A;
let CUR = path.join(__dirname, '..', 'shots', 'current-step-12');
const css12 =
  fs.readFileSync(path.join(__dirname, 'step11.css'), 'utf8') +
  fs.readFileSync(path.join(__dirname, 'step12.css'), 'utf8') +
  '.s12-opt.on .s11-sel{background:var(--bg3)}.s12-opt .s11-ta{background:var(--bg2)}';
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
const page = (pal, th) => {
  const B = F(CUR);
  const w = wrapper(pal, th);
  const full = (inner) => '<div class="s12-full">' + inner + '</div>';
  const foot1 = B.onFoot(B.back(true), B.cont());
  const foot2 = B.onFoot(B.back(), btn('Set up later', 'g') + B.cont());
  const foot3 = B.onFoot(B.back(), btn('Skip for now', 'g') + B.cont());
  const foot4 = (label) => B.onFoot(B.back(), B.cont(label));
  const S = {
    start: () =>
      B.win(
        pal,
        th,
        'Запуск приложения',
        full(
          B.startup('Starting Geniro', 'Opening your chats and teams · 6s', ''),
        ),
      ),
    onb2: () =>
      B.win(pal, th, 'Первый запуск, шаг 2: агенты', B.onb(1, B.body2, foot2)),
    onb4: () =>
      B.win(
        pal,
        th,
        'Первый запуск, шаг 4: с чего начать',
        B.onb(3, B.head4 + B.opts4(0), foot4('Open chat')),
      ),
    app: () =>
      B.appWin(
        pal,
        th,
        'Приложение: полоса предупреждения, обновление в заголовке, уведомление',
        'message-square',
        B.appBody(
          B.toastWrap(
            B.toast(
              'rotate-ccw',
              '6 entries forgotten',
              'Memory · restorable under Forgotten',
              'Undo',
            ),
          ),
        ),
        {
          upd: B.upd.install,
          strip: B.strip(Object.assign({}, B.AL.mem, { more: 2 })),
        },
      ),
    news: () =>
      B.appWin(
        pal,
        th,
        'После обновления: что нового',
        'message-square',
        B.appBody(''),
        {
          over:
            '<div class="s12-dim">' +
            B.whatsNew('1.349.4', '1.350.1') +
            '</div>',
        },
      ),
    tabPair: () =>
      B.tabWin(
        pal,
        th,
        'Планшет: подключение устройства',
        '<div class="s12-pc">' + B.pair({ foc: true, off: true }) + '</div>',
      ),
    pPair: () =>
      phone(
        pal,
        th,
        'Телефон: подключение устройства',
        '<div class="s12-pc">' +
          B.pair({ val: '4829', foc: true, off: true }) +
          '</div>',
      ),
    pPairErr: () =>
      phone(
        pal,
        th,
        'Телефон: неверный код',
        '<div class="s12-pc">' +
          B.pair({ val: '482913', err: 'Incorrect code.' }) +
          '</div>',
      ),
    pStrip: () =>
      phone(pal, th, 'Телефон: нет связи с Mac', B.pChats(B.strip(B.down))),
    pStart: () =>
      phone(
        pal,
        th,
        'Телефон: запуск',
        '<div class="s12-pc">' +
          B.startup('Starting Geniro', 'Opening your chats and teams', '') +
          '</div>',
      ),
    pErr: () =>
      phone(
        pal,
        th,
        'Телефон: сбой экрана',
        '<div class="s12-pc">' + B.errB + '</div>',
      ),
  };
  const colw = (parts, gap) =>
    '<div class="s11-col" style="gap:' +
    (gap || 18) +
    'px">' +
    parts.join('') +
    '</div>';
  const stack = (parts) =>
    '<div class="s12-stack">' + parts.join('') + '</div>';
  const frame = (inner, h) =>
    '<div style="height:' +
    h +
    'px;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:var(--bg2)">' +
    inner +
    '</div>';
  const cen = (inner, h) =>
    '<div style="min-height:' +
    (h || 300) +
    'px;display:grid;place-items:center;padding:20px 0">' +
    inner +
    '</div>';
  const g = [
    [
      'Запуск',
      [
        w(
          400,
          'Запуск: линия хода, что происходит, место под пояснение отведено заранее.',
          cen(B.startup('Starting Geniro', 'Opening your chats and teams', '')),
        ),
        w(
          400,
          'Дольше 12 секунд: появляется счёт секунд и пояснение — в уже отведённом месте.',
          cen(
            B.startup(
              'Starting Geniro',
              'Opening your chats and teams · 14s',
              'Still working. A large history takes longer to open, most of all on the first launch after a restart.',
            ),
          ),
        ),
        w(
          400,
          'Обновление данных после новой версии: шаги известны, линия показывает долю.',
          cen(
            B.startup(
              'Updating your data…',
              'Step 2 of 5',
              'This runs once, on the first launch of a new version. Keep Geniro open until it finishes.',
              40,
            ),
          ),
        ),
        w(
          400,
          'Локальный движок не запустился: причина, Retry и копирование деталей.',
          cen(
            B.startFail(
              'daemon exited with code 1 before it was ready (pid 48213): listen EADDRINUSE 127.0.0.1:47615',
            ),
          ),
        ),
        w(
          480,
          'Сбой экрана: текст ошибки переносится внутри своей рамки, Reload.',
          cen(B.errB, 240),
        ),
        w(
          400,
          'Приложение обновилось, пока окно было открыто.',
          cen(
            '<span style="font-size:13px;color:var(--tx2)">Loading the updated app…</span>',
            120,
          ),
        ),
      ],
    ],
    [
      'Первый запуск: каркас',
      [
        w(
          280,
          'Шаги слева: пройденный, текущий, будущие.',
          '<div style="height:420px;display:flex;border-radius:10px;overflow:hidden">' +
            B.onLeft(1).replace('border-radius:10px 0 0 0', '') +
            '</div>',
        ),
        w(
          780,
          'Шапка шага — на одном месте на всех четырёх шагах: номер, ход, название, Close guide.',
          stack(
            [0, 1, 2, 3].map(
              (i) =>
                '<div class="s12-om" style="border-radius:8px;overflow:hidden">' +
                B.onHead(i).replace('border-bottom', 'x-b') +
                '</div>',
            ),
          ),
        ),
        w(
          780,
          'Нижняя полоса — тоже на одном месте: Back слева, основное действие справа.',
          stack(
            [
              foot1,
              foot2,
              foot3,
              foot4('Open chat'),
              B.onFoot(
                B.back(true),
                '<span class="btn p off">' +
                  ic('loader-circle', 's') +
                  'Finishing…</span>',
              ),
            ].map(
              (f) =>
                '<div class="s12-om" style="border-radius:8px;overflow:hidden">' +
                f.replace('border-top:1px', 'x:1px') +
                '</div>',
            ),
          ),
        ),
      ],
    ],
    [
      'Первый запуск: шаги',
      [
        w(
          720,
          'Шаг 1 — How it works. Пример команды — строками, как на странице Teams.',
          colw([B.body1]),
        ),
        w(
          720,
          'Шаг 2 — Agents: готов, не выполнен вход, не установлен.',
          colw([B.body2]),
        ),
        w(
          720,
          'Шаг 2: ни один агент не готов — Continue недоступна, остаётся Set up later.',
          colw([
            B.body2none,
            '<div class="s12-om" style="border-radius:8px;overflow:hidden">' +
              B.onFoot(
                B.back(),
                btn('Set up later', 'g') + B.cont('', true),
              ).replace('border-top:1px', 'x:1px') +
              '</div>',
          ]),
        ),
        w(
          720,
          'Шаг 3 — Profiles: свои профили, только стандартная настройка, профили не поддерживаются.',
          colw([B.body3]),
        ),
        w(
          720,
          'Шаг 3: поддержка профилей ещё проверяется — место под кнопку занято заготовкой.',
          B.body3check,
        ),
        w(
          720,
          'Шаг 4 — First launch: выбран чат.',
          colw([B.head4 + B.opts4(0)]),
        ),
        w(
          720,
          'Шаг 4: выбрана команда и способ «Build with AI».',
          colw([B.opts4(1)]),
        ),
        w(
          720,
          'Шаг 4: команда из примера; импорт YAML — основная кнопка меняет подпись.',
          colw([
            B.opts4(1, B.teamWays(1) + B.agentPick),
            B.opts4(1, B.teamWays(3)),
            '<div class="row" style="justify-content:flex-end">' +
              B.cont('Choose YAML file') +
              '</div>',
          ]),
        ),
        w(
          720,
          'Ошибки шага 4 — строкой над действиями, выбор не сбрасывается.',
          colw(
            [
              B.onbErr(
                'Connect an agent in step 2 first, or choose Explore Geniro.',
              ),
              B.onbErr(
                'We couldn’t complete that setup action. Your choices are still here.',
              ),
            ],
            10,
          ),
        ),
      ],
    ],
    [
      'Подключение устройства',
      [
        w(
          400,
          'Пусто: поле в фокусе, кнопка недоступна.',
          cen(B.pair({ foc: true, off: true }), 380),
        ),
        w(400, 'Код введён.', cen(B.pair({ val: '482913' }), 380)),
        w(
          400,
          'Идёт подключение.',
          cen(B.pair({ val: '482913', busy: true, off: true }), 380),
        ),
        w(
          400,
          'Неверный код: текст ошибки — в отведённой строке под полем.',
          cen(B.pair({ val: '482913', err: 'Incorrect code.' }), 380),
        ),
        w(
          400,
          'Слишком много попыток.',
          cen(
            B.pair({
              val: '482913',
              err: 'Too many attempts — try again later. Try again in 30s.',
              off: true,
            }),
            380,
          ),
        ),
      ],
    ],
    [
      'Обновление приложения',
      [
        w(
          460,
          'Заголовок окна, справа: обновления нет; есть обновление; идёт загрузка; установка; готово к перезапуску; ошибка; обновление ставится не из приложения.',
          stack([
            B.tbs(''),
            B.tbs(B.upd.install),
            B.tbs(B.upd.progress),
            B.tbs(B.upd.installing),
            B.tbs(B.upd.restart),
            B.tbs(B.upd.error),
            B.tbs(B.upd.readout),
          ]),
        ),
        w(
          720,
          'После обновления: от какой версии к какой и все изменения между ними по видам.',
          B.whatsNew('1.349.4', '1.350.1'),
        ),
        w(
          560,
          'Первая запись о версии: только заметки текущей.',
          B.whatsNew(null, '1.350.1', 520, B.wnFirst),
        ),
      ],
    ],
    [
      'Полосы предупреждений',
      [
        w(
          980,
          'Одна строка под заголовком окна. Нет связи с локальным движком — красная; идёт повторная попытка.',
          stack([B.strip(B.down), B.strip(B.downBusy)]),
        ),
        w(
          980,
          'Предупреждения о памяти и диске: тред занял много памяти, тред быстро растёт, памяти мало на всём Mac, мало места на диске.',
          stack([
            B.strip(B.AL.mem),
            B.strip(B.AL.grow),
            B.strip(B.AL.press),
            B.strip(B.AL.disk),
          ]),
        ),
        w(
          980,
          'Команда останавливается; несколько предупреждений — по-прежнему одна строка и счётчик.',
          stack([
            B.strip(B.AL.stopping),
            B.strip(Object.assign({}, B.AL.mem, { more: 2 })),
            B.strip(Object.assign({}, B.down, { more: 3 })),
          ]),
        ),
        w(
          500,
          'Счётчик раскрывает список: у каждого предупреждения свои действия.',
          B.alist,
        ),
      ],
    ],
    [
      'Сообщение об ошибке на странице',
      [
        w(
          700,
          'Ошибка и предупреждение внутри страницы: значок, текст целиком, действие, закрыть.',
          stack([
            B.ban({
              m: 'Could not load the team: daemon GET /v1/teams/dev-team failed (500): database is locked',
              act: btn('Retry', 's'),
            }),
            B.ban({ m: 'The message was not sent: the chat is archived.' }),
            B.ban({
              warn: true,
              m: 'This team changed in another window. Reload to see it.',
              act: btn('Reload', 's'),
            }),
          ]),
        ),
      ],
    ],
    [
      'Уведомления',
      [
        w(
          384,
          'Системные уведомления рисует macOS; Geniro задаёт заголовок (имя треда) и текст. Агент ждёт ответа; ждёт разрешения; команда прервана.',
          stack([
            B.mac('Stripe webhook retries', 'Waiting for your answer.'),
            B.mac('Fix checkout totals', 'Waiting for approval.'),
            B.mac('Flaky deploy', 'Waiting for you to continue it.'),
          ]),
        ),
        w(
          384,
          'Ход закончен: первая строка ответа; ещё работают команды; без текста; сбой.',
          stack([
            B.mac('Landing polish', 'Done — the hero now loads the CDN fonts.'),
            B.mac(
              'Fix checkout totals',
              'Fixed the rounding in line totals and added three tests. (2 commands still running)',
            ),
            B.mac('Upgrade to React 19', 'The turn finished.'),
            B.mac(
              'Flaky deploy',
              'Failed: The lock is never released on the second retry.',
            ),
          ]),
        ),
        w(
          384,
          'Сообщение агента; ссылка ждёт входа; уроки; память и диск.',
          stack([
            B.mac('Landing polish', 'The dev server is running on port 5173.'),
            B.mac(
              'Q4 pricing',
              'An agent’s link to “Q4 pricing comparison” is waiting — sign in to Team bucket to share it.',
            ),
            B.mac(
              'Flaky deploy',
              '2 lessons saved to memory · 1 lesson waits for your review',
            ),
            B.mac(
              'Fix checkout totals',
              '“Fix checkout totals” is using 9.2 GB. claude · builder runs node (7.8 GB).',
            ),
          ]),
        ),
        w(
          460,
          'Уведомление внутри приложения: появляется внизу поверх страницы, ничего не сдвигает, гаснет через 8 секунд, под курсором ждёт.',
          stack([
            B.toast(
              'rotate-ccw',
              '6 entries forgotten',
              'Memory · restorable under Forgotten',
              'Undo',
            ),
            B.toast('check', '6 entries restored', '', ''),
            B.toast(
              'rotate-ccw',
              '14 entries forgotten by the cleanup of rarely used notes',
              'Memory · restorable under Forgotten',
              'Undo',
            ),
          ]),
        ),
        w(
          700,
          'Settings → Notifications: итог проверки — в самой строке, на месте пояснения.',
          blk([
            row(
              'Delivery',
              'Sent — you should have seen a banner. If you did not, macOS is holding it: open macOS settings and switch Geniro on under Notifications.',
              btn('macOS settings', 'g', 'external-link') +
                btn('Send a test', 's'),
            ),
            row(
              'Delivery',
              'Sent, but the system said nothing about it — check Notification Centre.',
              btn('macOS settings', 'g', 'external-link') +
                btn('Send a test', 's'),
            ),
          ]),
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
  return [
    pageHead('Редизайн Geniro — шаг 12', css12),
    '<div class="eyebrow">Редизайн Geniro · шаг 12 из 13</div>',
    '<h1>Служебные экраны</h1>',
    '<p class="lead">То, что видно не каждый день: запуск, первый запуск, подключение телефона, обновление, уведомления и полосы предупреждений. Правило «ничего не прыгает» здесь важнее всего — эти элементы появляются сами.</p>',
    themeBar,
    '<section style="margin-top:8px"><h2>Экраны</h2><div class="two">',
    figc(
      1280,
      800,
      S.onb2(),
      'Десктоп 1280 × 800: первый запуск, шаг 2. Шапка шага и нижняя полоса стоят на одном месте на всех шагах. Данные синтетические.',
    ),
    figc(
      1280,
      800,
      S.onb4(),
      'Первый запуск, шаг 4: с чего начать. Выбран чат; варианты с командой — ниже, в состояниях.',
    ),
    figc(
      1280,
      800,
      S.app(),
      'Приложение: одна полоса предупреждения под заголовком, обновление в заголовке окна, уведомление внизу поверх страницы.',
    ),
    figc(
      1280,
      800,
      S.news(),
      'После обновления: «What’s new» — окно по центру, а не на весь экран.',
    ),
    figc(1280, 800, S.start(), 'Запуск приложения.'),
    '</div><div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">',
    figc(834, 1112, S.tabPair(), 'Планшет: подключение устройства', 'tabf'),
    figc(390, 844, S.pPair(), 'Телефон: код вводится'),
    figc(390, 844, S.pPairErr(), 'Телефон: неверный код'),
    '</div><div class="ph3">',
    figc(390, 844, S.pStrip(), 'Телефон: нет связи с Mac'),
    figc(390, 844, S.pStart(), 'Телефон: запуск'),
    figc(390, 844, S.pErr(), 'Телефон: сбой экрана'),
    '</div></section>',
    '<section><h2>Что остаётся и что меняется</h2><div class="rule">',
    '<div><h3>Остаётся</h3><ul><li>Четыре шага первого запуска и все их варианты; гид открывается заново из Settings.</li><li>Тексты запуска, ошибок, подключения устройства и уведомлений.</li><li>Ничего не обновляется без нажатия; «What’s new» открывается один раз после обновления.</li><li>Системные уведомления рисует macOS — их вид не меняется.</li><li>Действия на предупреждении: Open processes, Stop command, закрыть.</li><li>Первый запуск, обновление и «What’s new» есть только на Mac; на телефоне и планшете — подключение, запуск, потеря связи и сбой.</li></ul></div>',
    '<div><h3>Меняется</h3><ul><li>Первый запуск устроен как страницы приложения: шаги слева, шапка 46 пикселей, колонка 680, действия в нижней полосе. Сейчас содержимое центрируется по высоте, и заголовок шага прыгает от шага к шагу.</li><li>Пример команды — строками участников вместо кружков, соединённых линией.</li><li>В словах первого запуска нет «graph»: команда — это участники с ролями, как на странице Teams.</li><li>Полоса предупреждений всегда одна строка: сколько бы их ни было, страница сдвигается один раз. Остальные — за счётчиком.</li><li>Обновление в заголовке окна названо словами («Update 1.351.0», «Restart to update»), а не одним номером версии; цвет нейтральный.</li><li>«What’s new» — окно по центру вместо окна на весь экран.</li><li>Уведомления внутри приложения появляются в одном месте — внизу по центру, поверх страницы.</li><li>На экране подключения появился логотип; у ошибки запуска и сбоя экрана — «Copy details»; у предупреждения о диске — «Open Storage». Это три новых действия.</li></ul></div>',
    '</div></section>',
    '<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>',
    specs,
    '</section>',
    '<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 12 принят» в чате или напишите, что поправить.</p><div class="qs"><div>',
    '<fieldset class="q"><legend>1. Первый запуск: каркас</legend>' +
      optc(
        'svc-onb-layout',
        'app',
        'Как страницы приложения: шапка и действия на одном месте',
        '',
        true,
      ) +
      optc(
        'svc-onb-layout',
        'centered',
        'Крупный заголовок, содержимое по центру высоты',
        'Как сейчас; заголовок шага меняет место от шага к шагу.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>2. Первый запуск: пример команды</legend>' +
      optc(
        'svc-onb-example',
        'rows',
        'Строками участников',
        'Как участники на странице Teams.',
        true,
      ) +
      optc(
        'svc-onb-example',
        'nodes',
        'Кружки, соединённые линией',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>3. Первый запуск: слова</legend>' +
      optc(
        'svc-onb-words',
        'members',
        'Без «graph»: участники с ролями; «Start empty» вместо «Draw a graph»',
        'Меняются тексты в приложении.',
        true,
      ) +
      optc('svc-onb-words', 'keep', 'Оставить тексты как есть', '') +
      '</fieldset>',
    '<fieldset class="q"><legend>4. Полосы предупреждений</legend>' +
      optc(
        'svc-strips',
        'one',
        'Всегда одна строка, остальные за счётчиком',
        '',
        true,
      ) +
      optc(
        'svc-strips',
        'stack',
        'Каждое предупреждение своей строкой',
        'Как сейчас; страница сдвигается на каждое.',
      ) +
      '</fieldset>',
    '</div><div>',
    '<fieldset class="q"><legend>5. Обновление в заголовке окна</legend>' +
      optc(
        'svc-update',
        'words',
        'Словами: «Update 1.351.0», «Restart to update»',
        '',
        true,
      ) +
      optc(
        'svc-update',
        'version',
        'Только номер версии со значком',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>6. «What’s new» после обновления</legend>' +
      optc('svc-whatsnew', 'dialog', 'Окно по центру', '', true) +
      optc('svc-whatsnew', 'full', 'На весь экран', 'Как сейчас.') +
      '</fieldset>',
    '<fieldset class="q"><legend>7. Уведомления внутри приложения</legend>' +
      optc(
        'svc-notice',
        'bottom',
        'В одном месте: внизу по центру, поверх страницы',
        '',
        true,
      ) +
      optc(
        'svc-notice',
        'local',
        'Там, где их показывает каждый экран',
        'Как сейчас.',
      ) +
      '</fieldset>',
    '<fieldset class="q"><legend>8. Три новых действия</legend>' +
      optc(
        'svc-new-actions',
        'add',
        'Добавить: логотип на подключении, Copy details, Open Storage',
        'Это новые возможности, а не только перерисовка.',
        true,
      ) +
      optc('svc-new-actions', 'skip', 'Не добавлять', '') +
      '</fieldset>',
    '<fieldset class="q"><legend>9. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 12" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>',
    '</div></div></section>',
    '<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп: четыре шага первого запуска.</p><div class="shots5" style="grid-template-columns:repeat(3,minmax(0,1fr))">',
    img(
      'd-onboarding-1.png',
      'Сейчас: шаг 1',
      'Шаг 1: заголовок шага на высоте 328',
    ),
    img(
      'd-onboarding-2.png',
      'Сейчас: шаг 2',
      'Шаг 2: тот же заголовок уже на высоте 442',
    ),
    img('d-onboarding-3.png', 'Сейчас: шаг 3', 'Шаг 3'),
    img('d-onboarding-4.png', 'Сейчас: шаг 4', 'Шаг 4: выбран чат'),
    img(
      'd-onboarding-4-team.png',
      'Сейчас: шаг 4, команда',
      'Шаг 4: выбрана команда — заголовок уехал вверх',
    ),
    '</div></section>',
    '<section><h2>Дальше</h2><p class="lead">Шаг 13 — лист дизайн-системы (цвета, кнопки, поля, меню, окна, движение) и итоговая спецификация. После него — реализация.</p></section>',
    pageFoot(),
  ].join('\n');
};
fs.writeFileSync(
  path.join(__dirname, '..', 'step-12-service.html'),
  page(process.argv[3] || 'ink', process.argv[4] || 'dark'),
);
if (process.argv[2]) {
  if (process.argv[5]) CUR = process.argv[5];
  const out = page(process.argv[3] || 'ink', process.argv[4] || 'dark');
  fs.writeFileSync(process.argv[2], out);
  console.log(JSON.stringify({ bytes: out.length }));
}
