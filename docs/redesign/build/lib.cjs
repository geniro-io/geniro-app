// Shared mock-generator library for the redesign tour. Loads the CSS and static strings
// from the last REPL dump and defines the small helpers every step page uses.
const fs = require('fs');
const path = require('path');
const M = {};
const gen = fs.readFileSync(path.join(__dirname, 'step8.gen.js'), 'utf8');
for (const line of gen.split('\n')) {
  const m = line.match(/^M\.(\w+) = (".*");$/);
  if (m) {
    try {
      M[m[1]] = JSON.parse(m[2]);
    } catch (e) {
      /* not a plain string */
    }
  }
}
const ic = (n, c = '') =>
  '<i data-lucide="' + n + '" class="ic ' + c + '"></i>';
const btn = (label, kind = 's', icon = '', extra = '') =>
  '<span class="btn ' +
  kind +
  ' ' +
  extra +
  '">' +
  (icon ? ic(icon, 's') : '') +
  label +
  '</span>';
const AV = { m: 'M', k: 'K', t: 'T', r: 'R', d: 'D', u: 'S' };
const av = (k, extra = '') =>
  '<span class="av ak-' + k + ' ' + extra + '">' + AV[k] + '</span>';
const avs = (keys, ring = 'var(--bg3)', extra = '') =>
  '<span class="avs" style="--avs-ring:' +
  ring +
  '">' +
  keys.map((k) => av(k, extra)).join('') +
  '</span>';
const rail = (on) =>
  M.rail
    .replace('<div class="a-ni on">', '<div class="a-ni">')
    .replace(
      new RegExp('<div class="a-ni ?">(<i data-lucide="' + on + '")'),
      '<div class="a-ni on">$1',
    );
const tabsP = (on, list) =>
  '<div class="ptabs">' +
  list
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
const figc = (w, h, body, capt, cls = '') =>
  '<figure class="' +
  cls +
  '" style="margin:0"><div class="fit" data-w="' +
  w +
  '" data-h="' +
  h +
  '" style="max-width:' +
  w +
  'px;aspect-ratio:' +
  w +
  '/' +
  h +
  '"><div>' +
  body +
  '</div></div><figcaption class="frame-cap">' +
  capt +
  '</figcaption></figure>';
const optc = (name, value, title, desc, rec) =>
  '<label class="opt"><input type="radio" name="' +
  name +
  '" value="' +
  value +
  '" data-geniro-answer="' +
  name +
  '"><span><span>' +
  title +
  (rec ? '<span class="rec">рекомендую</span>' : '') +
  '</span>' +
  (desc ? '<span class="d">' + desc + '</span>' : '') +
  '</span></label>';
const wrapper =
  (pal, th) =>
  (w, c, body, cls = 'sp-pad') =>
    '<figure class="sp" style="flex-basis:' +
    w +
    'px"><div class="fit" data-w="' +
    w +
    '" style="max-width:' +
    w +
    'px"><div style="width:' +
    w +
    'px"><div class="mk sp-b ' +
    cls +
    '" data-dir="a" data-pal="' +
    pal +
    '" data-th="' +
    th +
    '">' +
    body +
    '</div></div></div><figcaption class="frame-cap">' +
    c +
    '</figcaption></figure>';
const desk = (pal, th, label, railIcon, inner) =>
  '<div class="mk desk" data-dir="a" data-pal="' +
  pal +
  '" data-th="' +
  th +
  '" role="img" aria-label="' +
  label +
  '">' +
  M.titleBar +
  '<div class="a-body">' +
  rail(railIcon) +
  inner +
  '</div></div>';
const tablet = (pal, th, label, railIcon, inner, over = '') =>
  '<div class="mk tab" data-dir="a" data-pal="' +
  pal +
  '" data-th="' +
  th +
  '" role="img" aria-label="' +
  label +
  '"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">' +
  ic('wifi', 's') +
  ic('battery-full') +
  '</span></div><div class="a-body">' +
  rail(railIcon) +
  inner +
  '</div>' +
  over +
  '</div>';
const phone = (pal, th, label, inner) =>
  '<div class="mk phone" data-dir="a" data-pal="' +
  pal +
  '" data-th="' +
  th +
  '" role="img" aria-label="' +
  label +
  '">' +
  M.statusBar +
  inner +
  '</div>';
const phoneTabs = (on) =>
  '<div class="ap-tabs">' +
  [
    ['message-square', 'Chats', 3],
    ['radio-tower', 'Command', 0],
    ['square-kanban', 'Tasks', 0],
    ['users-round', 'Teams', 0],
    ['ellipsis', 'More', 0],
  ]
    .map(
      ([i, t, n]) =>
        '<div class="ap-tab ' +
        (t === on ? 'on' : '') +
        '">' +
        ic(i) +
        '<span>' +
        t +
        '</span>' +
        (n ? '<span class="a-badge">' + n + '</span>' : '') +
        '</div>',
    )
    .join('') +
  '</div><div style="background:var(--bg1)"><div class="home"><i></i></div></div>';
const pBack = (t, s, right) =>
  '<div class="ap-th"><span class="ap-ib">' +
  ic('chevron-left', 'l') +
  '</span><div class="grow" style="min-width:0"><div class="t tr">' +
  t +
  '</div>' +
  (s ? '<div class="s"><span class="tr">' + s + '</span></div>' : '') +
  '</div>' +
  (right === undefined
    ? '<span class="ap-ib">' + ic('ellipsis', 'l') + '</span>'
    : right) +
  '</div>';
const dlg = (w, title, body, foot = '', sub = '') =>
  '<div class="dlg" style="width:' +
  w +
  'px;display:flex;flex-direction:column"><div class="dl-h"><span class="tr">' +
  title +
  '</span>' +
  (sub
    ? '<span class="fa" style="font-weight:400;font-size:12.5px;white-space:nowrap">' +
      sub +
      '</span>'
    : '') +
  '<span class="grow"></span><span class="a-ib">' +
  ic('x') +
  '</span></div>' +
  body +
  (foot ? '<div class="dl-f">' + foot + '</div>' : '') +
  '</div>';
const allCss = () =>
  [
    'cssPage1',
    'cssBase',
    'cssALayout',
    'cssPal',
    'css1',
    'cssV',
    'css2',
    'css3',
    'css4',
    'css5',
    'css6',
    'css6b',
    'css6c',
    'css7',
    'css8',
  ]
    .map((k) => M[k] || '')
    .join('');
const pageHead = (title, extraCss = '') =>
  '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
  title +
  '</title>\n<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">\n<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></scr' +
  'ipt>\n<style>' +
  allCss() +
  extraCss +
  '</style></head><body><div class="pg">';
const pageFoot = () =>
  '</div><script>' + M.script1 + '</scr' + 'ipt></body></html>';
const themeBar =
  '<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>';
module.exports = {
  M,
  ic,
  btn,
  av,
  avs,
  rail,
  tabsP,
  figc,
  optc,
  wrapper,
  desk,
  tablet,
  phone,
  phoneTabs,
  pBack,
  dlg,
  allCss,
  pageHead,
  pageFoot,
  themeBar,
};
