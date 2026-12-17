import { ARTIFACT_TOKEN_NAMES, themeVar } from './artifact-runtime';

const TOKENS = Object.fromEntries(
  ARTIFACT_TOKEN_NAMES.map((name) => [name, themeVar(name)]),
);

/**
 * The house palette: every colour a page writes in its own CSS — its inline
 * style sheets, Tailwind's generated one and its `style` attributes, now and
 * as its script adds more — rewritten in place to the app token for the role
 * it plays, so two agents' pages share one palette and both follow the theme.
 *
 * CSS cannot select an element by the colour it was given, so this runs in the
 * page. It rewrites the declarations rather than the elements, which keeps a
 * `:hover` or an `.active` rule working.
 *
 * A colour is read against the page's own ground, taken with the house style
 * switched off for one synchronous read. A neutral background becomes the
 * ground itself (transparent), a raised surface, a subtle panel or an inverse
 * band; neutral text becomes the body text, the muted text or the text on a
 * fill; a neutral border becomes the border token. A chromatic colour becomes
 * the success, warning or danger token whose hue is nearest, else the accent,
 * and a pale tint becomes a tint of it. Corner radii between 2px and 32px take
 * the app's radius.
 *
 * Solid fills are for controls: a rule whose elements span an area (a header
 * band, a card) gets a tint or the subtle panel instead, its text the body
 * colour, and its accent border a softened one. A colour filling a label that
 * is not a control (a pill, a badge, a band) becomes a tint of it with its text
 * in that colour, while a fill with no text (a bar, a dot) stays solid, and
 * a small element whose text is a status colour keeps a tint of that status
 * even where its own fill is close to the ground, so a row of status pills
 * stays a row of pills. A dark or greyish colour (a brown, a slate) is ink,
 * never a status: as a border it becomes the body text colour, as its text does.
 *
 * Left as the page wrote it: anything already reading a `--geniro-` token,
 * every custom property (the page's own, and the host's tokens on the root:
 * a rewritten `--geniro-radius` would read itself and every corner under it
 * would square off), a dark translucent veil that darkens the page's own
 * ground and has no text on it (a scrim stays translucent and black in both
 * themes; one that holds text is a panel and is mapped like any fill, since
 * a text colour written for the page's ground cannot read on it in both
 * themes), style sheets loaded from a CDN
 * (the browser does not let a page read them), SVG and canvas drawing,
 * translucent shadows, and the layout.
 */
function paletteScript(skip: string): string {
  return `
(function () {
  var T = ${JSON.stringify(TOKENS)};
  var house = document.querySelector('style[data-geniro="house"]');
  var ctx = null;
  try {
    var canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  } catch (err) {
    ctx = null;
  }
  var NOT_COLOURS = { transparent: 1, currentcolor: 1, inherit: 1, initial: 1, unset: 1, revert: 1, none: 1 };
  var parsed = new Map();
  function hex(text) {
    var m = /^#([0-9a-f]{3,8})$/.exec(text);
    if (!m || [3, 4, 6, 8].indexOf(m[1].length) < 0) return null;
    var h = m[1].length < 5 ? m[1].replace(/./g, '$&$&') : m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  function rgbText(text) {
    var m = /^rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+)(%?))?\\s*\\)$/.exec(text);
    if (!m) return null;
    var a = m[4] === undefined ? 1 : m[5] ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a: a };
  }
  function parse(text) {
    text = String(text || '').trim();
    if (parsed.has(text)) return parsed.get(text);
    var low = text.toLowerCase();
    var out = null;
    if (low && !NOT_COLOURS[low] && low.indexOf('var(') < 0) {
      if (ctx) {
        ctx.fillStyle = '#010203';
        ctx.fillStyle = text;
        if (ctx.fillStyle !== '#010203' || low === '#010203') {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillRect(0, 0, 1, 1);
          var d = ctx.getImageData(0, 0, 1, 1).data;
          out = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
        }
      } else {
        out = hex(low) || rgbText(low) || (low === 'white' ? { r: 255, g: 255, b: 255, a: 1 } : low === 'black' ? { r: 0, g: 0, b: 0, a: 1 } : null);
      }
    }
    parsed.set(text, out);
    return out;
  }
  function linear(v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function describe(c) {
    var r = linear(c.r), g = linear(c.g), b = linear(c.b);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    var A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    var B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return {
      l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      a: A,
      b: B,
      chroma: Math.sqrt(A * A + B * B),
      hue: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360,
      y: 0.2126 * r + 0.7152 * g + 0.0722 * b
    };
  }
  function contrast(a, b) {
    return (Math.max(a.y, b.y) + 0.05) / (Math.min(a.y, b.y) + 0.05);
  }
  function hueGap(a, b) {
    var d = Math.abs(a - b);
    return Math.min(d, 360 - d);
  }
  var NEUTRAL = 0.02;
  var WARM = 0.07;
  var SHADE_MIN = 0.25;
  var SHADE_MAX = 0.95;
  var SHADE_RATIO = 0.9;
  function neutral(t) {
    if (t.chroma < NEUTRAL) return true;
    if (Math.sqrt(Math.pow(t.a - ground.a, 2) + Math.pow(t.b - ground.b, 2)) < NEUTRAL) return true;
    return ground.chroma >= 0.015 && t.chroma < WARM && hueGap(t.hue, ground.hue) <= 30;
  }
  var ground = describe({ r: 255, g: 255, b: 255 });
  var groundRgb = { r: 255, g: 255, b: 255 };
  function onGround(c) {
    return describe({ r: c.r * c.a + groundRgb.r * (1 - c.a), g: c.g * c.a + groundRgb.g * (1 - c.a), b: c.b * c.a + groundRgb.b * (1 - c.a) });
  }
  function readGround() {
    if (house) house.disabled = true;
    try {
      var body = document.body;
      var chain = [document.documentElement];
      if (body) {
        var wide = body.getBoundingClientRect().width * 0.9;
        var tall = Math.max(body.scrollHeight, 1) * 0.6;
        chain.push(body);
        var el = body;
        for (var depth = 0; depth < 4 && el; depth++) {
          var next = null;
          for (var i = 0; i < el.children.length; i++) {
            var rect = el.children[i].getBoundingClientRect();
            if (rect.width >= wide && rect.height >= tall) { next = el.children[i]; break; }
          }
          if (next) chain.push(next);
          el = next;
        }
      }
      for (var k = 0; k < chain.length; k++) {
        var c = parse(getComputedStyle(chain[k]).backgroundColor);
        if (c && c.a > 0.5) groundRgb = c;
      }
      ground = describe(groundRgb);
    } finally {
      if (house) house.disabled = false;
    }
  }
  var statusHues = null;
  function statusOf(hue) {
    if (!statusHues) {
      statusHues = {};
      var probe = document.createElement('i');
      probe.style.display = 'none';
      (document.body || document.documentElement).appendChild(probe);
      ['success', 'warning', 'danger'].forEach(function (name) {
        probe.style.color = T[name];
        var c = parse(getComputedStyle(probe).color) || parse(resolveVars(T[name], 0));
        if (c) statusHues[name] = describe(c).hue;
      });
      probe.remove();
    }
    if (accentHue !== null && hueGap(accentHue, hue) <= 15) return 'primary';
    var best = 'primary', gap = 36;
    for (var name in statusHues) {
      var d = hueGap(statusHues[name], hue);
      if (d < gap) { gap = d; best = name; }
    }
    return best;
  }
  var accentHue = null;
  var ACCENTS = 'a[href], button, [role="button"], h1, h2, h3, [class*="btn"], [class*="button"]';
  function readAccent() {
    var votes = {};
    var els = document.querySelectorAll(ACCENTS);
    for (var i = 0; i < els.length && i < 400; i++) {
      if (els[i].closest('${skip}')) continue;
      var cs = getComputedStyle(els[i]);
      [cs.color, cs.backgroundColor, cs.borderTopColor].forEach(function (value) {
        var c = parse(value);
        if (!c || c.a < 0.5) return;
        var t = describe(c);
        if (t.chroma < WARM) return;
        var bucket = Math.round(t.hue / 30) % 12;
        var v = votes[bucket] || (votes[bucket] = { n: 0, x: 0, y: 0 });
        v.n++;
        v.x += Math.cos(t.hue * Math.PI / 180);
        v.y += Math.sin(t.hue * Math.PI / 180);
      });
    }
    var top = null;
    for (var key in votes) if (!top || votes[key].n > top.n) top = votes[key];
    if (top) accentHue = (Math.atan2(top.y, top.x) * 180 / Math.PI + 360) % 360;
  }
  function tint(name) {
    return name === 'primary'
      ? 'color-mix(in srgb, ' + T.primary + ' 6%, ' + T.surface + ')'
      : 'color-mix(in srgb, ' + T[name] + ' 14%, transparent)';
  }
  var PSEUDO = /::?(hover|active|focus-visible|focus-within|focus|visited|before|after|placeholder|marker|selection|first-line|first-letter)\b/g;
  function scope(selector, element) {
    return { selector: selector, element: element, list: null };
  }
  function elementsOf(ctx) {
    if (!ctx) return [];
    if (!ctx.list) {
      ctx.list = [];
      if (ctx.element) ctx.list = [ctx.element];
      else if (ctx.selector) {
        try {
          var found = document.querySelectorAll(ctx.selector.replace(PSEUDO, '') || '*:not(*)');
          for (var i = 0; i < found.length && i < 40; i++) ctx.list.push(found[i]);
        } catch (err) {
          ctx.list = [];
        }
      }
    }
    return ctx.list;
  }
  var CONTROLS = 'button, a[href], input, select, textarea, summary, [role="button"], [class*="btn"], [class*="button"]';
  function control(el) {
    try { return el.matches(CONTROLS); } catch (err) { return false; }
  }
  var tinted = new WeakMap();
  function labels(ctx) {
    return elementsOf(ctx).some(function (el) { return !control(el) && /\\S/.test(el.textContent || ''); });
  }
  function large(el) {
    var r = el.getBoundingClientRect();
    return r.height > 40 && r.width * r.height > 20000;
  }
  function spansArea(ctx) {
    return elementsOf(ctx).some(function (el) { return !control(el) && large(el); });
  }
  function quiet(t) {
    return neutral(t) || (t.chroma < WARM && Math.abs(t.l - ground.l) >= 0.22);
  }
  function filled(el) {
    var cs = getComputedStyle(el);
    var value = cs.backgroundColor;
    var c = parse(value);
    var painted = c ? c.a > 0.04 : !!value && value !== 'transparent' && value !== 'rgba(0, 0, 0, 0)';
    return painted || (!!cs.backgroundImage && cs.backgroundImage !== 'none');
  }
  function fillOf(el) {
    for (var node = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (filled(node)) return node;
    }
    return null;
  }
  function onFill(ctx) {
    var els = elementsOf(ctx);
    for (var i = 0; i < els.length; i++) {
      var fill = fillOf(els[i]);
      if (!fill) continue;
      if (large(fill)) return T.fg;
      if (control(fill)) continue;
      if (tinted.has(fill)) return T[tinted.get(fill)];
      var c = parse(getComputedStyle(fill).backgroundColor);
      if (!c) continue;
      var t = describe(c);
      if (t.chroma < WARM) continue;
      return T[statusOf(t.hue)];
    }
    return T['primary-fg'];
  }
  function statusText(ctx) {
    var els = elementsOf(ctx);
    for (var i = 0; i < els.length; i++) {
      if (large(els[i])) return null;
      var c = parse(getComputedStyle(els[i]).color);
      if (!c) continue;
      var t = describe(c);
      if (t.chroma < WARM) continue;
      var name = statusOf(t.hue);
      return name === 'primary' ? null : name;
    }
    return null;
  }
  function holdsText(ctx) {
    var els = elementsOf(ctx);
    for (var i = 0; i < els.length; i++) {
      var walker = document.createTreeWalker(els[i], NodeFilter.SHOW_TEXT);
      for (var n = 0, node = walker.nextNode(); node && n < 60; n++, node = walker.nextNode()) {
        var parent = node.parentElement;
        if (parent && /\\S/.test(node.nodeValue) && !/^(SCRIPT|STYLE)$/.test(parent.tagName) && fillOf(parent) === els[i]) return true;
      }
    }
    return false;
  }
  function veil(c) {
    if (c.a < SHADE_MIN || c.a >= SHADE_MAX) return false;
    var t = describe(c);
    return t.chroma < WARM && t.l < 0.5 && onGround(c).l < ground.l * SHADE_RATIO;
  }
  function underVeil(ctx) {
    var els = elementsOf(ctx);
    for (var i = 0; i < els.length; i++) {
      for (var node = els[i].parentElement; node && node !== document.documentElement; node = node.parentElement) {
        var c = parse(getComputedStyle(node).backgroundColor);
        if (c && veil(c)) return true;
      }
    }
    return false;
  }
  function background(c, state, ctx) {
    if (c.a < 0.04 || (veil(c) && !holdsText(ctx))) return null;
    var t = onGround(c), d = Math.abs(t.l - ground.l);
    if (quiet(t)) {
      if (d >= 0.35) return spansArea(ctx) ? T.subtle : T.fg;
      var pill = !state && t.chroma >= NEUTRAL ? statusText(ctx) : null;
      if (pill) return tint(pill);
      if (d < 0.035) return state ? T.subtle : underVeil(ctx) ? T.surface : 'transparent';
      return t.l > ground.l ? T.surface : T.subtle;
    }
    var name = statusOf(t.hue);
    if (d < 0.22 || spansArea(ctx) || labels(ctx)) {
      elementsOf(ctx).forEach(function (el) { tinted.set(el, name); });
      return tint(name);
    }
    return state ? 'color-mix(in srgb, ' + T[name] + ' 85%, ' + T.bg + ')' : T[name];
  }
  function text(c, state, ctx) {
    if (c.a < 0.04) return null;
    var t = onGround(c), k = contrast(t, ground);
    if (k < 2.2) return onFill(ctx);
    if (t.chroma < WARM) return k >= 7.5 ? T.fg : T.muted;
    return T[statusOf(t.hue)];
  }
  function border(c, state, ctx) {
    if (c.a < 0.04) return null;
    var t = onGround(c);
    if (quiet(t)) return !spansArea(ctx) && contrast(t, ground) >= 7.5 ? T.fg : T.border;
    var name = statusOf(t.hue);
    return Math.abs(t.l - ground.l) < 0.22 || spansArea(ctx)
      ? 'color-mix(in srgb, ' + T[name] + ' ' + (spansArea(ctx) ? 25 : 40) + '%, ' + T.border + ')'
      : T[name];
  }
  function shadow(c, state, ctx) {
    return c.a >= 0.6 ? border(c, state, ctx) : null;
  }
  var ROLE = { background: background, text: text, border: border, shadow: shadow };
  function roleOf(prop) {
    if (prop === 'background-color' || prop === 'background-image' || prop === 'background') return 'background';
    if (prop === 'color' || prop === '-webkit-text-fill-color' || prop === 'text-decoration-color' || prop === 'caret-color' || prop === 'text-emphasis-color') return 'text';
    if (/radius$/.test(prop)) return 'radius';
    if (prop === 'box-shadow') return 'shadow';
    if (/^(border|outline|column-rule)/.test(prop) && (/color$/.test(prop) || /^(border|outline)(-(top|right|bottom|left))?$/.test(prop))) return 'border';
    return null;
  }
  var SHORTHANDS = ['background', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color', 'outline', 'border-radius'];
  function resolveVars(value, depth) {
    if (value.indexOf('var(') < 0) return value;
    if (depth > 5) return null;
    var root = getComputedStyle(document.documentElement);
    var out = value.replace(/var\\(\\s*(--[\\w-]+)\\s*(?:,\\s*([^()]*(?:\\([^()]*\\)[^()]*)*))?\\)/g, function (all, name, fallback) {
      var v = root.getPropertyValue(name).trim();
      return v || (fallback ? fallback.trim() : all);
    });
    return out === value ? null : resolveVars(out, depth + 1);
  }
  var COLOUR = /#[0-9a-fA-F]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\\((?:[^()]|\\([^()]*\\))*\\)|\\b[a-zA-Z]+\\b/g;
  function radius(value) {
    var changed = false;
    var out = value.replace(/(\\d*\\.?\\d+)(px|rem|em)\\b/g, function (all, n, unit) {
      var px = parseFloat(n) * (unit === 'px' ? 1 : 16);
      if (px < 2 || px > 32) return all;
      changed = true;
      return T.radius;
    });
    return changed ? out : null;
  }
  function remap(value, role, state, ctx) {
    if (!value || value.indexOf('--geniro-') >= 0) return null;
    var plain = resolveVars(value, 0);
    if (plain === null) return null;
    if (role === 'radius') return radius(plain);
    var map = ROLE[role];
    var changed = false;
    var out = plain.split(/(url\\([^)]*\\))/).map(function (part) {
      if (/^url\\(/.test(part)) return part;
      return part.replace(COLOUR, function (word) {
        var c = parse(word);
        var next = c && map(c, state, ctx);
        if (!next) return word;
        changed = true;
        return next;
      });
    }).join('');
    return changed ? out : null;
  }
  function restyle(style, state, ctx) {
    if (!style) return;
    SHORTHANDS.forEach(function (prop) {
      var v = style.getPropertyValue(prop);
      if (!v || v.indexOf('var(') < 0 || v.indexOf('--geniro-') >= 0) return;
      var next = remap(v, roleOf(prop), state, ctx);
      if (next) style.setProperty(prop, next, style.getPropertyPriority(prop));
    });
    var props = [];
    for (var i = 0; i < style.length; i++) props.push(style[i]);
    props.forEach(function (prop) {
      if (prop.indexOf('--') === 0) return;
      var role = roleOf(prop);
      if (!role) return;
      var next = remap(style.getPropertyValue(prop), role, state, ctx);
      if (next) style.setProperty(prop, next, style.getPropertyPriority(prop));
    });
  }
  var STATE = /:(hover|active|focus|focus-visible|focus-within)\\b|\\.(active|selected|current)\\b|\\[aria-(selected|pressed|current)/;
  function walk(rules) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (rule.style) restyle(rule.style, STATE.test(rule.selectorText || ''), scope(rule.selectorText || '', null));
      if (rule.cssRules) walk(rule.cssRules);
      if (rule.styleSheet) {
        try { walk(rule.styleSheet.cssRules); } catch (err) { /* a sheet from another origin cannot be read */ }
      }
    }
  }
  function ours(node) {
    return !node || (node.getAttribute && node.getAttribute('data-geniro')) || (node.closest && node.closest('${skip}'));
  }
  function sheets() {
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i];
      if (ours(sheet.ownerNode)) continue;
      try { walk(sheet.cssRules); } catch (err) { /* a sheet from another origin cannot be read */ }
    }
  }
  function inline(root) {
    var list = root.querySelectorAll ? root.querySelectorAll('[style]') : [];
    if (root.getAttribute && root.getAttribute('style') !== null) restyle(root.style, false, scope(null, root));
    for (var i = 0; i < list.length; i++) {
      if (!(list[i].closest && list[i].closest('${skip}'))) restyle(list[i].style, false, scope(null, list[i]));
    }
  }
  var pending = false;
  function pass() {
    pending = false;
    if (accentHue === null) readAccent();
    sheets();
    inline(document.documentElement);
  }
  function later() {
    if (pending) return;
    pending = true;
    Promise.resolve().then(pass);
  }
  readGround();
  pass();
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'attributes') {
        if (!(r.target.closest && r.target.closest('${skip}'))) restyle(r.target.style, false, scope(null, r.target));
      } else {
        later();
        return;
      }
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  window.addEventListener('load', later);
})();
`.trim();
}

export const ARTIFACT_PALETTE_SCRIPT = paletteScript('svg');

/**
 * The house palette for a version of the component format: the same script,
 * leaving a `g-custom` block's own `<style>` and `style` attributes as written,
 * as it leaves SVG.
 */
export const ARTIFACT_COMPONENTS_PALETTE_SCRIPT =
  paletteScript('svg, g-custom');
