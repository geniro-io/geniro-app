import {
  type ArtifactKind,
  MAX_ARTIFACT_ANSWER_NAME_LENGTH,
  MAX_ARTIFACT_ANSWERS_BYTES,
} from '../chat.types';
import { ARTIFACT_IMAGE_EXTENSIONS } from './artifact-html-images';

/**
 * The window event geniro's frame wrapper fires once it has written the host's
 * theme tokens onto the page — the one signal the runtime below re-themes on.
 */
export const ARTIFACT_THEME_EVENT = 'geniro:theme';

/**
 * The window event the runtime fires when the page saves an answer, carrying the
 * one it changed (`{name, value, seq}`, `value` null when it was forgotten, `seq`
 * counting this page's saves); the frame wrapper hands it to the host, which keeps
 * it for the agent.
 */
export const ARTIFACT_ANSWER_EVENT = 'geniro:answer';

/**
 * The window event the frame wrapper fires with the answers the host keeps for this
 * page (`{values, confirmed}`): as the page opens, after each of this page's own
 * saves lands — `confirmed` then names the `seq` each saved answer reached — and
 * whenever another frame of the page saves one.
 */
export const ARTIFACT_ANSWERS_EVENT = 'geniro:answers';

/**
 * A value naming a picture on the machine that published the page: an absolute
 * path or a `file:` address, the two spellings the store accepts in an `<img src>`.
 */
const LOCAL_PICTURE_PATTERN = `^(?:file:|/(?!/)).*\\.(?:jpeg|${ARTIFACT_IMAGE_EXTENSIONS.join('|')})$`;

/**
 * What every `--geniro-*` token falls back to when no host has supplied it —
 * the light theme's own values.
 *
 * ONE table feeding the runtime's `token()`, the component kit's `var()`
 * fallbacks, the Tailwind bridge and the frame wrapper's base style, so a page
 * drawn before the host's theme message lands (or opened as a file with no host
 * at all) is in one palette. Keyed by the token's name WITHOUT the `--geniro-`
 * prefix.
 *
 * TWIN PARSER: `THEME_TOKENS` in `apps/ui/src/renderer/chats/artifact-theme.ts`
 * names the same tokens and the app token each is read from, and
 * `apps/ui/src/renderer/styles/themes/light.css` holds the values.
 * `artifact-runtime.spec.ts` reads both and fails when this table disagrees.
 */
const FALLBACK: Record<string, string> = {
  fg: '#171717',
  muted: '#616161',
  bg: '#fcfcfc',
  surface: '#ffffff',
  subtle: '#f0f0f0',
  border: '#e3e3e3',
  primary: '#171717',
  'primary-fg': '#ffffff',
  success: '#0f8546',
  warning: '#a2671f',
  danger: '#d6304f',
  'chart-1': '#3d3d3d',
  'chart-2': '#0f8546',
  'chart-3': '#0b78b8',
  'chart-4': '#5b3fd0',
  'chart-5': '#c2338a',
  font: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  'font-mono':
    "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
  radius: '8px',
};

/** Every token a page may read, without the `--geniro-` prefix. */
export const ARTIFACT_TOKEN_NAMES: readonly string[] = Object.keys(FALLBACK);

/** `var(--geniro-<name>, <fallback>)` — a token as page CSS should read it. */
export function themeVar(name: string): string {
  const fallback = FALLBACK[name];
  if (fallback === undefined) {
    throw new Error(`no fallback for the artifact token --geniro-${name}`);
  }
  return `var(--geniro-${name}, ${fallback})`;
}

/**
 * Whether a page of this kind gets the house style: every kind but a
 * `prototype`, a mockup of another product, which keeps its own look.
 */
export function takesHouseStyle(kind: ArtifactKind | null): boolean {
  return kind !== 'prototype';
}

/**
 * How a stored version's markup is read when it is served. `components`: a
 * version published as a whole page once the component set existed, written in
 * its `<g-*>` tags (`artifact-components.ts`). `legacy`: every version before
 * it, and every edit of a page that predates it, rendered exactly as before.
 */
export type ArtifactFormat = 'legacy' | 'components';

/**
 * The pinned builds a component loads when the page has not loaded the library
 * itself, and the URLs the `show_artifact` description names.
 */
export const ARTIFACT_LIBRARY_URLS = {
  echarts:
    'https://cdnjs.cloudflare.com/ajax/libs/echarts/6.1.0/echarts.min.js',
  mermaid:
    'https://cdnjs.cloudflare.com/ajax/libs/mermaid/11.15.0/mermaid.min.js',
  hljs: 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.2/highlight.min.js',
} as const;

/** Set on a table that does not fit the box around it, with the width it may take. */
const WIDE_TABLE_ATTRIBUTE = 'data-geniro-wide';
const TABLE_ROOM_PROPERTY = '--geniro-table-room';
/** A table giving way in a full row is never held narrower: it would read as a strip. */
const MIN_TABLE_ROOM = 160;
/** Set on text let break inside a run with no space in it, so the page fits its width. */
const BREAK_ATTRIBUTE = 'data-geniro-break';

/**
 * How a table too wide for its box is held inside it, on every page under the
 * house style: the runtime marks the table, and the mark makes it scroll
 * sideways at the width it may take. Marked in place rather than wrapped,
 * so the page's own selectors go on matching.
 *
 * It sits in `geniro-elements`, the lowest layer, so `display` yields to the
 * page (a table it hides stays hidden), while the widths are `!important`
 * and hold against a page that forced the table wider.
 *
 * Only the marked table is styled: a rule letting the boxes around it shrink
 * also squeezes a table its row had room for.
 */
export const ARTIFACT_TABLE_STYLE = `
table[${WIDE_TABLE_ATTRIBUTE}] { display: block; box-sizing: border-box !important; overflow-x: auto !important; width: var(${TABLE_ROOM_PROPERTY}) !important; min-width: 0 !important; max-width: 100% !important; flex-shrink: 0 !important; }
`.trim();

/**
 * How text the runtime marked wraps: `anywhere` rather than `break-word`, so a
 * flex or grid box holding the run may shrink below it, though never to a
 * column of single letters. Never on a whole page, which would let every short
 * column break inside its words.
 */
export const ARTIFACT_BREAK_STYLE = `
[${BREAK_ATTRIBUTE}] { overflow-wrap: anywhere !important; min-width: min(100%, 8em) !important; }
[${BREAK_ATTRIBUTE}] table { overflow-wrap: normal; }
`.trim();

/**
 * The page-side reading of the theme (`theme()`, `token()`), shared with a
 * plugin's page (`v1/plugins/utils/plugin-page-html.ts`). It expects `root` and
 * `FALLBACK` in its scope.
 */
export const ARTIFACT_THEME_READER_SCRIPT = `  // Whitespace collapsed: a font stack the host sends keeps its stylesheet's
  // line breaks, and an unnormalized value never equals the same theme read
  // again — which would redraw every diagram on the first theme message.
  function read(style, key) {
    var value = style.getPropertyValue('--geniro-' + key).replace(/\\s+/g, ' ').trim();
    return value || FALLBACK[key] || '';
  }

  function token(name) {
    var key = String(name).replace(/^--/, '').replace(/^geniro-/, '');
    return read(getComputedStyle(root), key);
  }

  function readPalette(style) {
    return [1, 2, 3, 4, 5].map(function (i) {
      return read(style, 'chart-' + i);
    });
  }

  function isDark(bg) {
    var match = /^#([0-9a-f]{6})$/i.exec(bg);
    if (!match) {
      return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    var n = parseInt(match[1], 16);
    return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128;
  }

  function theme() {
    var style = getComputedStyle(root);
    var bg = read(style, 'bg');
    return {
      fg: read(style, 'fg'),
      muted: read(style, 'muted'),
      bg: bg,
      surface: read(style, 'surface'),
      subtle: read(style, 'subtle'),
      border: read(style, 'border'),
      primary: read(style, 'primary'),
      success: read(style, 'success'),
      warning: read(style, 'warning'),
      danger: read(style, 'danger'),
      palette: readPalette(style),
      font: read(style, 'font'),
      mono: read(style, 'font-mono'),
      radius: read(style, 'radius'),
      dark: isDark(bg)
    };
  }

`;

/** The theme's values a page falls back to, as the page-side script holds them. */
export const ARTIFACT_THEME_FALLBACK_JSON = JSON.stringify(FALLBACK);

/**
 * geniro's own helpers inside an artifact page, run BEFORE the page's script.
 *
 * The page loads its libraries from the CDNs its CSP admits; this is what makes
 * them look like part of the app without the agent restating the palette in
 * every option object. `geniro.chart(el, option)` creates an ECharts chart in
 * the app's theme and follows a theme switch; under the house style the page's
 * own `echarts.init` does too, unless it names a theme of its own. Every
 * ECharts chart, a prototype's included, is redrawn when its element changes
 * size, which ECharts never does by itself. Chart.js
 * gets the same defaults and series palette the moment its UMD build assigns
 * `window.Chart`; Mermaid
 * diagrams, Lucide icons and highlight.js blocks are themed and drawn on
 * DOMContentLoaded. Every adapter is a no-op when its library is absent, so a
 * page that uses none of them pays for a few kilobytes of dead code.
 *
 * Under the house style it also keeps a wide table inside its card
 * ({@link ARTIFACT_TABLE_STYLE}) and lets a long unbroken run wrap where it
 * would stretch the page ({@link ARTIFACT_BREAK_STYLE}), on a page already
 * published too.
 *
 * It also repoints what a page's click-to-enlarge reads. The store copies a
 * picture in through its `<img src>` alone, so the same path left in the `href`
 * or `data-*` of the element holding that picture names a file the page's policy
 * refuses. Done here rather than in the store so a page already published is
 * mended too, and the served page does not carry each picture twice.
 *
 * And it closes a `<dialog>` from a submit button of its `method="dialog"`
 * form itself — validity, a cancelable `submit`, then `close` with the
 * button's value — and on Enter in the one text field of such a form that has
 * no submit button, where a browser submits it implicitly. The frame and the
 * share envelope are sandboxed without `allow-forms`, which refuses that
 * submission too. It does so in a saved file as well, cancelling the
 * browser's own, so every reading behaves the same.
 *
 * It must not spell the frame's postMessage tags or the frame wrapper's own
 * markers: it also ships in the RAW document a saved file is built from, which
 * carries none of the frame plumbing.
 */
export function artifactRuntimeScript(
  kind: ArtifactKind | null,
  format: ArtifactFormat = 'legacy',
): string {
  const components = format === 'components';
  return `
(function () {
  if (window.geniro) return;
  var HOUSE = ${takesHouseStyle(kind)};
  var root = document.documentElement;
  var FALLBACK = ${JSON.stringify(FALLBACK)};
  var THEME_EVENT = ${JSON.stringify(ARTIFACT_THEME_EVENT)};

${ARTIFACT_THEME_READER_SCRIPT}  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else setTimeout(fn, 0);
  }

  function attempt(label, fn) {
    try {
      fn();
    } catch (err) {
      console.warn('geniro: could not theme ' + label, err);
    }
  }

  // A library's UMD build assigns its global the moment it runs, and a page
  // uses it from a body script long before DOMContentLoaded — so anything
  // that must be in place before the page's first call is set up from an
  // accessor on that global rather than on a later event.
  function whenGlobal(name, callback) {
    if (window[name]) {
      callback(window[name]);
      return;
    }
    var held;
    Object.defineProperty(window, name, {
      configurable: true,
      enumerable: true,
      get: function () {
        return held;
      },
      set: function (value) {
        Object.defineProperty(window, name, {
          configurable: true,
          enumerable: true,
          writable: true,
          value: value
        });
        held = value;
        callback(value);
      }
    });
  }

  // ---- ECharts ----
  function echartsTheme(t) {
    var axis = {
      axisLine: { lineStyle: { color: t.border } },
      axisTick: { lineStyle: { color: t.border } },
      axisLabel: { color: t.muted },
      splitLine: { lineStyle: { color: [t.border] } },
      nameTextStyle: { color: t.muted }
    };
    return {
      color: t.palette,
      backgroundColor: 'transparent',
      textStyle: { color: t.fg, fontFamily: t.font },
      title: { textStyle: { color: t.fg }, subtextStyle: { color: t.muted } },
      legend: { textStyle: { color: t.muted }, inactiveColor: t.border, pageTextStyle: { color: t.muted } },
      tooltip: {
        backgroundColor: t.surface,
        borderColor: t.border,
        textStyle: { color: t.fg, fontFamily: t.font }
      },
      categoryAxis: axis,
      valueAxis: axis,
      logAxis: axis,
      timeAxis: axis,
      line: { lineStyle: { width: 2 }, symbolSize: 6 },
      visualMap: { textStyle: { color: t.muted } },
      dataZoom: { textStyle: { color: t.muted } }
    };
  }

  var charts = [];
  var echartsInit = null;
  var sized = typeof WeakSet === 'function' ? new WeakSet() : null;

  function followSize(instance, el) {
    if (typeof ResizeObserver !== 'function' || !instance || typeof instance.resize !== 'function' || !el || typeof el !== 'object') return;
    if (sized) {
      if (sized.has(instance)) return;
      sized.add(instance);
    }
    var observer = new ResizeObserver(function () {
      if (instance.isDisposed && instance.isDisposed()) observer.disconnect();
      else instance.resize();
    });
    observer.observe(el);
  }

  function themedChart(echarts, el, opts) {
    var instance = (echartsInit || echarts.init).call(echarts, el, echartsTheme(theme()), opts);
    if (charts.indexOf(instance) === -1) charts.push(instance);
    return instance;
  }

  // ECharts' own names for its stock look: a chart drawn in one of them, or in
  // none, has no theme of its own.
  function stockTheme(chosen) {
    return chosen === undefined || chosen === null || chosen === '' || chosen === 'default' || chosen === 'light' || chosen === 'dark';
  }

  // The UMD build assigns window.echarts an empty object and only then puts
  // init on it, so init is caught by an accessor when it is not there yet.
  function adoptEcharts(echarts) {
    if (!echarts || typeof echarts !== 'object' || echarts.__geniro) return;
    echarts.__geniro = true;
    function wrap(init) {
      echartsInit = init;
      return function (el, chosen, opts) {
        var instance = HOUSE && stockTheme(chosen) ? themedChart(echarts, el, opts) : init.call(echarts, el, chosen, opts);
        followSize(instance, el);
        return instance;
      };
    }
    if (typeof echarts.init === 'function') {
      echarts.init = wrap(echarts.init);
      return;
    }
    var wrapped;
    Object.defineProperty(echarts, 'init', {
      configurable: true,
      enumerable: true,
      get: function () {
        return wrapped;
      },
      set: function (value) {
        wrapped = typeof value === 'function' ? wrap(value) : value;
      }
    });
  }
  whenGlobal('echarts', adoptEcharts);

  function chart(target, option, opts) {
    var echarts = window.echarts;
    if (!echarts || !echarts.init) {
      throw new Error('geniro.chart needs ECharts: load its script tag above the script that calls it');
    }
    var el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) throw new Error('geniro.chart found no element for ' + target);
    var instance = themedChart(echarts, el, opts);
    if (option) instance.setOption(option);
    followSize(instance, el);
    return instance;
  }

  // ---- Chart.js ----
  // The colours this runtime last WROTE onto each dataset. A dataset is
  // recoloured on a theme switch only while it still holds them — one the page
  // coloured itself, before or after, is left alone.
  var written = new WeakMap();
  var PER_POINT = /^(pie|doughnut|polarArea)$/;

  function colourDatasets(instance) {
    var style = getComputedStyle(root);
    var palette = readPalette(style);
    var type = instance && instance.config ? instance.config.type : '';
    var sets = (instance && instance.data && instance.data.datasets) || [];
    for (var i = 0; i < sets.length; i++) {
      var ds = sets[i];
      var last = written.get(ds);
      var untouched = ds.backgroundColor === undefined && ds.borderColor === undefined;
      var stillOurs = last && ds.backgroundColor === last.background && ds.borderColor === last.border;
      if (!untouched && !stillOurs) {
        written.delete(ds);
        continue;
      }
      if (PER_POINT.test(type)) {
        var fills = [];
        for (var j = 0; j < (ds.data || []).length; j++) fills.push(palette[j % palette.length]);
        ds.backgroundColor = fills;
        ds.borderColor = read(style, 'surface');
      } else {
        ds.borderColor = palette[i % palette.length];
        ds.backgroundColor = palette[i % palette.length];
      }
      written.set(ds, { background: ds.backgroundColor, border: ds.borderColor });
    }
  }

  function chartJsDefaults(Chart) {
    var t = theme();
    Chart.defaults.color = t.muted;
    Chart.defaults.borderColor = t.border;
    if (Chart.defaults.font) Chart.defaults.font.family = t.font;
  }

  function setupChartJs(Chart) {
    if (!Chart || !Chart.defaults || !Chart.register || Chart.__geniro) return;
    Chart.__geniro = true;
    attempt('Chart.js', function () {
      chartJsDefaults(Chart);
      Chart.register({ id: 'geniroPalette', beforeInit: colourDatasets, beforeUpdate: colourDatasets });
    });
  }
  whenGlobal('Chart', setupChartJs);

  // ---- Mermaid ----
  // mermaid.initialize REPLACES the site config, so the page's own options are
  // recorded and merged under every call this runtime makes — otherwise its
  // securityLevel or flowchart settings would be wiped on the first redraw.
  var mermaidPage = {};
  var mermaidInit = null;

  function adoptMermaid(mermaid) {
    if (!mermaid || !mermaid.initialize || mermaid.__geniro) return;
    mermaid.__geniro = true;
    mermaidInit = mermaid.initialize;
    mermaid.initialize = function (config) {
      mermaidPage = config || {};
      return mermaidInit.call(mermaid, mermaidConfig(theme()));
    };
  }
  whenGlobal('mermaid', adoptMermaid);

  function mermaidConfig(t) {
    var ours = {
      startOnLoad: false,
      theme: 'base',
      fontFamily: t.font,
      themeVariables: {
        darkMode: t.dark,
        fontFamily: t.font,
        background: t.surface,
        primaryColor: t.subtle,
        primaryTextColor: t.fg,
        primaryBorderColor: t.border,
        secondaryColor: t.surface,
        secondaryTextColor: t.fg,
        secondaryBorderColor: t.border,
        tertiaryColor: t.bg,
        tertiaryTextColor: t.fg,
        tertiaryBorderColor: t.border,
        mainBkg: t.subtle,
        nodeBorder: t.border,
        lineColor: t.muted,
        textColor: t.fg,
        titleColor: t.fg,
        clusterBkg: t.bg,
        clusterBorder: t.border,
        edgeLabelBackground: t.surface,
        noteBkgColor: t.surface,
        noteTextColor: t.fg,
        noteBorderColor: t.border
      }
    };
    var config = {};
    var key;
    for (key in ours) config[key] = ours[key];
    for (key in mermaidPage) {
      if (key !== 'themeVariables') config[key] = mermaidPage[key];
    }
    // A page that picked a theme of its own gets that theme's variables, not
    // ours on top of it.
    var base = config.theme === 'base' ? ours.themeVariables : {};
    var variables = {};
    for (key in base) variables[key] = base[key];
    for (key in mermaidPage.themeVariables || {}) variables[key] = mermaidPage.themeVariables[key];
    config.themeVariables = variables;
    return config;
  }

  // Mermaid replaces a diagram's source with its SVG, so the source is kept
  // on the element — as markup, since a label may carry <br> — to draw it
  // again in a new theme.
  function renderMermaid(t) {
    var mermaid = window.mermaid;
    if (!mermaid || !mermaid.run) return;
    adoptMermaid(mermaid);
    if (!mermaidInit) return;
    var nodes = document.querySelectorAll('.mermaid');
    var pending = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      // Drawn already, from a source this runtime never saw (the page ran
      // mermaid itself): its markup is SVG now, not a diagram to redraw.
      if (node.hasAttribute('data-processed') && !node.hasAttribute('data-geniro-source')) continue;
      if (node.hasAttribute('data-geniro-source')) {
        node.removeAttribute('data-processed');
        node.innerHTML = node.getAttribute('data-geniro-source');
      } else {
        node.setAttribute('data-geniro-source', node.innerHTML);
      }
      pending.push(node);
    }
    mermaidInit.call(mermaid, mermaidConfig(t));
    if (pending.length === 0) return;
    var run = mermaid.run({ nodes: pending });
    if (run && run.catch) {
      run.catch(function (err) {
        console.warn('geniro: a mermaid diagram could not be drawn', err);
      });
    }
  }

  // ---- Lucide, highlight.js ----
  function icons() {
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
  }
  function highlight() {
    if (window.hljs && window.hljs.highlightAll) window.hljs.highlightAll();
  }

  // ---- theme switches ----
  var listeners = [];
  function onTheme(callback) {
    listeners.push(callback);
  }

  var applied = null;
  function retheme() {
    var t = theme();
    var signature = JSON.stringify(t);
    if (signature === applied) return;
    applied = signature;
    for (var i = 0; i < charts.length; i++) {
      var instance = charts[i];
      if (instance.isDisposed && instance.isDisposed()) continue;
      if (instance.setTheme) {
        attempt('a chart', function () {
          instance.setTheme(echartsTheme(t));
        });
      }
    }
    var Chart = window.Chart;
    if (Chart && Chart.__geniro) {
      attempt('Chart.js', function () {
        chartJsDefaults(Chart);
        var all = Chart.instances || {};
        for (var key in all) {
          if (all[key] && all[key].update) all[key].update('none');
        }
      });
    }
    attempt('mermaid', function () {
      renderMermaid(t);
    });
    for (var k = 0; k < listeners.length; k++) {
      var listener = listeners[k];
      attempt('a page listener', function () {
        listener(t);
      });
    }
  }
  window.addEventListener(THEME_EVENT, retheme);

  // An element holding a second picture says nothing about which one its path meant.
  function repointPicturePaths() {
    var localPicture = new RegExp(${JSON.stringify(LOCAL_PICTURE_PATTERN)}, 'i');
    var images = document.querySelectorAll('img[src^="data:"]');
    for (var i = 0; i < images.length; i++) {
      var uri = images[i].getAttribute('src');
      var node = images[i];
      while (node && node.querySelectorAll('img').length <= 1) {
        for (var j = 0; j < node.attributes.length; j++) {
          var attribute = node.attributes[j];
          if (
            (attribute.name === 'href' || attribute.name.indexOf('data-') === 0) &&
            localPicture.test(attribute.value.trim())
          ) {
            attribute.value = uri;
          }
        }
        node = node.parentElement;
      }
    }
  }

  ready(function () {
    applied = JSON.stringify(theme());
    attempt('mermaid', function () {
      renderMermaid(theme());
    });
    attempt('icons', icons);
    attempt('code', highlight);
    attempt('picture paths', repointPicturePaths);
  });

  // ---- Wide tables ----
  // A table wider than the box around it runs past its card and is cut off on a
  // phone. Only one that does not fit is marked, so a wide screen is untouched.
  var WIDE = ${JSON.stringify(WIDE_TABLE_ATTRIBUTE)};
  var ROOM = ${JSON.stringify(TABLE_ROOM_PROPERTY)};
  var MIN_ROOM = ${MIN_TABLE_ROOM};

  // The narrowest box around the table, or no limit when one of them already
  // scrolls sideways.
  function roomFor(table) {
    var room = Infinity;
    for (var node = table.parentElement; node && node !== root; node = node.parentElement) {
      var style = getComputedStyle(node);
      if (node !== document.body && (style.overflowX === 'auto' || style.overflowX === 'scroll')) return Infinity;
      if (node.clientWidth > 0) room = Math.min(room, node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    }
    return room;
  }

  function hold(table, width) {
    table.style.setProperty(ROOM, width + 'px');
    table.setAttribute(WIDE, '');
  }

  function release(table) {
    table.removeAttribute(WIDE);
    table.style.removeProperty(ROOM);
  }

  // How far each box around the table, the page last, is run past its edge.
  function overflows(table) {
    var found = [];
    for (var node = table.parentElement; node; node = node.parentElement) found.push(node.scrollWidth - node.clientWidth);
    return found;
  }

  // A flex or grid item grows to hold its table, so the box itself looks wide
  // enough and the row or page around it is what runs over. Only what goes away
  // with the table taking no room is the table's: the rest is a neighbour's.
  function excessOf(table) {
    var before = overflows(table);
    if (!before.some(function (over) { return over > 1; })) return 0;
    hold(table, 0);
    var after = overflows(table);
    release(table);
    var excess = 0;
    for (var i = 0; i < before.length; i++) {
      if (before[i] - after[i] > excess) excess = before[i] - after[i];
    }
    return excess;
  }

  function fitTable(table) {
    var parent = table.parentElement;
    if (table.hasAttribute(WIDE) || table.offsetWidth === 0 || !parent || parent.closest('table')${components ? " || table.closest('g-table')" : ''}) return;
    var room = roomFor(table);
    if (room === Infinity) return;
    var width = table.offsetWidth;
    var excess = excessOf(table);
    if (excess > 1) room = Math.min(room, Math.max(width - excess, MIN_ROOM));
    if (width > room + 1) hold(table, Math.floor(room));
  }

  // ---- Unbroken runs ----
  // A path, a URL or a hash has nowhere to wrap, and a flex or grid box grows
  // to hold it, so the page runs wider than a phone. Only while it does, the
  // text holding such a run is let break anywhere, the longest run first.
  var BREAK = ${JSON.stringify(BREAK_ATTRIBUTE)};
  var LONG_RUN = /\\S{16,}/g;

  function overrun() {
    return root.scrollWidth - root.clientWidth;
  }

  // Text the page keeps on one line, draws in a picture, or that a table or a
  // scrolling box already holds.
  function keptWhole(element) {
    if (element.ownerSVGElement || element.closest('table, svg, script, style')) return true;
    var white = getComputedStyle(element).whiteSpace;
    if (white === 'nowrap' || white === 'pre') return true;
    for (var node = element; node && node !== document.body; node = node.parentElement) {
      if (/auto|scroll|hidden|clip/.test(getComputedStyle(node).overflowX)) return true;
    }
    return false;
  }

  function longRuns() {
    var longest = new Map();
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (var node = walker.nextNode(); node; node = walker.nextNode()) {
      var element = node.parentElement;
      var runs = node.data.match(LONG_RUN);
      if (!element || !runs) continue;
      for (var i = 0; i < runs.length; i++) {
        if (runs[i].length > (longest.get(element) || 0)) longest.set(element, runs[i].length);
      }
    }
    return Array.from(longest.keys())
      .filter(function (found) { return !found.hasAttribute(BREAK) && !keptWhole(found); })
      .sort(function (a, b) { return longest.get(b) - longest.get(a); });
  }

  // Whether any text was marked. When breaking it takes nothing off what runs
  // over, the cause is something else and the marks are taken back.
  function breakLongRuns() {
    if (!document.body) return false;
    var before = overrun();
    if (before <= 1) return false;
    var found = longRuns();
    var added = [];
    for (var i = 0; i < found.length && overrun() > 1; i++) {
      found[i].setAttribute(BREAK, '');
      added.push(found[i]);
    }
    if (overrun() < before) return true;
    added.forEach(function (element) { element.removeAttribute(BREAK); });
    return false;
  }

  function fitPage() {
    // A table changes size as it is shown (a disclosure, a tab) or filled.
    var sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(function (entries) {
      requestAnimationFrame(function () {
        for (var i = 0; i < entries.length; i++) fitTable(entries[i].target);
      });
    }) : null;
    var watched = new WeakSet();
    function fitTables() {
      var tables = document.querySelectorAll('table');
      for (var i = 0; i < tables.length; i++) {
        if (sizes && !watched.has(tables[i])) {
          watched.add(tables[i]);
          sizes.observe(tables[i]);
        }
        fitTable(tables[i]);
      }
    }
    function releaseTables() {
      var marked = document.querySelectorAll('table[' + WIDE + ']');
      for (var i = 0; i < marked.length; i++) release(marked[i]);
    }

    // Tables first, so text breaks only for what no table explains; a table is
    // then measured afresh without the run that stretched the page.
    function fitAll() {
      fitTables();
      if (!breakLongRuns()) return;
      releaseTables();
      fitTables();
    }

    var scheduled = false;
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () {
        scheduled = false;
        fitAll();
      });
    }

    // The room changes with the page's width alone: everything is measured
    // afresh then.
    var width = root.clientWidth;
    window.addEventListener('resize', function () {
      if (root.clientWidth === width) return;
      width = root.clientWidth;
      releaseTables();
      var broken = document.querySelectorAll('[' + BREAK + ']');
      for (var i = 0; i < broken.length; i++) broken[i].removeAttribute(BREAK);
      fitAll();
    });

    new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
    // A disclosure opened or a tab shown changes the page's height alone.
    if (sizes && document.body) new ResizeObserver(schedule).observe(document.body);
    window.addEventListener('load', fitAll);
    fitAll();
  }

  if (HOUSE) {
    ready(function () {
      attempt('page fit', fitPage);
    });
  }

  // ---- Answers ----
  // What the user picks on the page, kept by the app for the agent to read. A
  // control marked data-geniro-answer="<name>" is saved as it changes (a marked
  // button when it is pressed) and put back when the page opens; script saves with
  // geniro.saveAnswer and hears the kept answers through geniro.onAnswers. Each
  // save announces only the answer it changed, so two frames of one page never
  // undo each other's picks. Without a host nothing is kept.
  var ANSWER_EVENT = ${JSON.stringify(ARTIFACT_ANSWER_EVENT)};
  var ANSWERS_EVENT = ${JSON.stringify(ARTIFACT_ANSWERS_EVENT)};
  var MAX_ANSWERS = ${MAX_ARTIFACT_ANSWERS_BYTES};
  var MAX_NAME = ${MAX_ARTIFACT_ANSWER_NAME_LENGTH};
  var answers = {};
  var unconfirmed = {};
  var saves = 0;
  var answersRestored = false;
  var restoring = false;
  var answerListeners = [];

  function copyOf(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function saveAnswer(name, value) {
    var key = String(name);
    if (key === '' || key.length > MAX_NAME || key === '__proto__') {
      console.warn('geniro: an answer needs a name of 1 to ' + MAX_NAME + ' characters');
      return false;
    }
    var next = copyOf(answers);
    var kept = null;
    if (value !== undefined && value !== null) {
      var text;
      try {
        text = JSON.stringify(value);
      } catch (err) {
        console.warn('geniro: an answer must be JSON', err);
        return false;
      }
      if (text === undefined) return false;
      kept = JSON.parse(text);
      next[key] = kept;
    } else {
      delete next[key];
    }
    if (JSON.stringify(next).length > MAX_ANSWERS) {
      console.warn('geniro: the answers are over ' + MAX_ANSWERS + ' characters; not saved');
      return false;
    }
    answers = next;
    saves += 1;
    unconfirmed[key] = { value: kept, seq: saves };
    window.dispatchEvent(new CustomEvent(ANSWER_EVENT, { detail: { name: key, value: kept, seq: saves } }));
    return true;
  }

  function isFormControl(element) {
    return element.tagName === 'INPUT' || element.tagName === 'SELECT' || element.tagName === 'TEXTAREA';
  }

  function controlsNamed(name) {
    var all = document.querySelectorAll('[data-geniro-answer]');
    var found = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].getAttribute('data-geniro-answer') === name) found.push(all[i]);
    }
    return found;
  }

  function pressedValue(element) {
    var value = element.getAttribute('value');
    return value === null ? (element.textContent || '').trim() : value;
  }

  function readControls(controls) {
    var first = controls[0];
    if (first.type === 'radio') {
      for (var i = 0; i < controls.length; i++) {
        if (controls[i].checked) return controls[i].value;
      }
      return null;
    }
    if (first.type === 'checkbox') {
      if (controls.length === 1) return first.checked;
      var picked = [];
      for (var j = 0; j < controls.length; j++) {
        if (controls[j].checked) picked.push(controls[j].value);
      }
      return picked;
    }
    if (first.tagName === 'SELECT' && first.multiple) {
      var chosen = [];
      for (var k = 0; k < first.options.length; k++) {
        if (first.options[k].selected) chosen.push(first.options[k].value);
      }
      return chosen;
    }
    return first.value;
  }

  function changed(control) {
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Sets each control to the answer, firing input and change only on a control
  // whose state moved — on a radio group, the one that became checked — as the
  // browser does for a user's pick.
  function writeControls(controls, value) {
    for (var i = 0; i < controls.length; i++) {
      var control = controls[i];
      if (!isFormControl(control)) {
        control.setAttribute('aria-pressed', String(value !== undefined && value !== null && pressedValue(control) === value));
      } else if (control.type === 'radio') {
        var checked = control.value === value;
        if (control.checked !== checked) {
          control.checked = checked;
          if (checked) changed(control);
        }
      } else if (control.type === 'checkbox') {
        var ticked = Array.isArray(value) ? value.indexOf(control.value) !== -1 : value === true;
        if (control.checked !== ticked) {
          control.checked = ticked;
          changed(control);
        }
      } else if (control.tagName === 'SELECT' && control.multiple) {
        var picked = Array.isArray(value) ? value : [];
        var moved = false;
        for (var j = 0; j < control.options.length; j++) {
          var selected = picked.indexOf(control.options[j].value) !== -1;
          if (control.options[j].selected !== selected) {
            control.options[j].selected = selected;
            moved = true;
          }
        }
        if (moved) changed(control);
      } else {
        var text = value === undefined || value === null ? '' : String(value);
        if (control.value !== text) {
          control.value = text;
          changed(control);
        }
      }
    }
  }

  function onControl(event) {
    if (restoring) return;
    var control = event.target;
    var name = control && control.getAttribute ? control.getAttribute('data-geniro-answer') : null;
    if (!name || !isFormControl(control)) return;
    var choice = control.type === 'radio' || control.type === 'checkbox' || control.tagName === 'SELECT';
    if (event.type === 'input' && choice) return;
    var controls = controlsNamed(name).filter(isFormControl);
    if (controls.length > 0) saveAnswer(name, readControls(controls));
  }

  // A press counts on a marked button-like element itself, never on a marked
  // container: a row marked as a whole would save its own text, not a pick.
  function onPress(event) {
    var node = event.target;
    var pressed = node && node.closest ? node.closest('button, a, [role="button"]') : null;
    if (!pressed || !pressed.hasAttribute('data-geniro-answer') || event.button !== 0) return;
    var name = pressed.getAttribute('data-geniro-answer');
    var value = pressedValue(pressed);
    if (saveAnswer(name, value)) writeControls(controlsNamed(name), value);
  }

  document.addEventListener('change', onControl, true);
  document.addEventListener('input', onControl, true);
  document.addEventListener('click', onPress, true);

  // A frame sandboxed without allow-forms refuses every form submission, a method="dialog" one included.
  var BLOCKS_IMPLICIT_SUBMISSION = /^(text|search|email|url|tel|password|date|month|week|time|datetime-local|number)$/;

  function isSubmitButton(control) {
    var type = control.type;
    return control.tagName === 'BUTTON' ? type === 'submit' : control.tagName === 'INPUT' && (type === 'submit' || type === 'image');
  }

  function blocksImplicitSubmission(control) {
    return control.tagName === 'INPUT' && BLOCKS_IMPLICIT_SUBMISSION.test(control.type);
  }

  function submitToDialog(event, form, submitter) {
    var method = submitter && submitter.hasAttribute('formmethod') ? submitter.getAttribute('formmethod') : form.getAttribute('method');
    var dialog = String(method).trim().toLowerCase() === 'dialog' ? form.closest('dialog') : null;
    if (!dialog || !dialog.open) return;
    event.preventDefault();
    if (!form.noValidate && !(submitter && submitter.formNoValidate) && !form.reportValidity()) return;
    var init = { bubbles: true, cancelable: true, submitter: submitter };
    var submit = typeof SubmitEvent === 'function' ? new SubmitEvent('submit', init) : new Event('submit', init);
    if (!form.dispatchEvent(submit)) return;
    if (submitter && submitter.type !== 'image' && submitter.hasAttribute('value')) dialog.close(submitter.value);
    else dialog.close();
  }

  window.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0) return;
    var target = event.target;
    var control = target && target.closest ? target.closest('button, input') : null;
    if (control && control.form && isSubmitButton(control)) submitToDialog(event, control.form, control);
  });

  // A form with a submit button is submitted on Enter through a click on that button.
  window.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.key !== 'Enter' || event.isComposing) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    var field = event.target;
    if (!field || !field.form || !blocksImplicitSubmission(field)) return;
    var form = field.form;
    var fields = 0;
    for (var i = 0; i < form.elements.length; i++) {
      var control = form.elements[i];
      if (isSubmitButton(control)) return;
      if (blocksImplicitSubmission(control)) fields++;
    }
    if (fields === 1) submitToDialog(event, form, null);
  });

  // The kept answers, from the host as the page opens, after each of this page's
  // saves lands, and whenever another frame of the page saves. A pick this page
  // made that the host has not confirmed yet stays over them; one it confirmed
  // gives way, so a newer pick from another frame shows.
  window.addEventListener(ANSWERS_EVENT, function (event) {
    var detail = event.detail;
    var kept = detail && detail.values;
    if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return;
    var confirmed = detail.confirmed && typeof detail.confirmed === 'object' ? detail.confirmed : {};
    var merged = copyOf(kept);
    for (var key in unconfirmed) {
      if (typeof confirmed[key] === 'number' && confirmed[key] >= unconfirmed[key].seq) {
        delete unconfirmed[key];
      } else if (unconfirmed[key].value === null) {
        delete merged[key];
      } else {
        merged[key] = unconfirmed[key].value;
      }
    }
    var names = {};
    for (var before in answers) names[before] = true;
    for (var after in merged) names[after] = true;
    answers = merged;
    answersRestored = true;
    restoring = true;
    try {
      for (var name in names) {
        var controls = controlsNamed(name);
        if (controls.length > 0) {
          attempt('answer ' + name, function () {
            writeControls(controls, answers[name]);
          });
        }
      }
    } finally {
      restoring = false;
    }
    for (var i = 0; i < answerListeners.length; i++) {
      var listener = answerListeners[i];
      attempt('answers', function () {
        listener(copyOf(answers));
      });
    }
  });

  function onAnswers(callback) {
    answerListeners.push(callback);
    if (answersRestored) {
      setTimeout(function () {
        callback(copyOf(answers));
      }, 0);
    }
  }

  window.geniro = {
    token: token,
    theme: theme,
    palette: function () {
      return readPalette(getComputedStyle(root));
    },
    onTheme: onTheme,
    chart: chart,
    echartsTheme: function () {
      return echartsTheme(theme());
    },
    icons: icons,
    saveAnswer: saveAnswer,
    answers: function () {
      return copyOf(answers);
    },
    onAnswers: onAnswers
  };${components ? componentsPass() : ''}
})();
`.trim();
}

/**
 * The page runtime's component pass, for a version of the new format: spliced
 * INSIDE {@link artifactRuntimeScript}'s closure, so it reads that closure's
 * helpers by name — `ready`, `attempt`, `chart`, `theme`, `renderMermaid`,
 * and the answers' `answers`, `restoring`, `controlsNamed` and
 * `writeControls`, so a `g-choice` or `g-field` saves and is filled through the
 * same path as any `data-geniro-answer` control.
 *
 * It writes no colour, radius or translucent fill into a `style` attribute: the
 * look is the components sheet's alone, which the house palette never rewrites.
 */
function componentsPass(): string {
  return `
  // ---- Components ----
  // A page of the new format is built from <g-*> tags. Each is styled by the
  // components sheet; the ones that need markup or behaviour are upgraded here
  // once their children are parsed, in the light DOM, so answers, links,
  // folder buttons and pictures keep working through the same paths.
  (function () {
    function wordsFor(lang) {
      return /^ru\\b/i.test(lang)
      ? {
          noRows: 'Строк пока нет',
          empty: 'Пусто',
          copy: 'Копировать',
          copied: 'Скопировано',
          copyFailed: 'Выделено — нажмите ⌘C',
          pick: 'Рекомендую',
          chartFailed: 'График не загрузился',
          diagramFailed: 'Схема не загрузилась',
          more: function (n) {
            var word = n % 10 === 1 && n % 100 !== 11 ? 'колонка' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'колонки' : 'колонок';
            return 'Ещё ' + n + ' ' + word + ' справа — прокрутите вбок →';
          }
        }
      : {
          noRows: 'No rows yet',
          empty: 'Empty',
          copy: 'Copy',
          copied: 'Copied',
          copyFailed: 'Selected — press ⌘C',
          pick: 'Recommended',
          chartFailed: 'The chart could not load',
          diagramFailed: 'The diagram could not load',
          more: function (n) {
            return n + ' more column' + (n === 1 ? '' : 's') + ' to the right — scroll sideways →';
          }
        };
    }
    function pageLang() {
      return root.getAttribute('lang') || (document.body && document.body.getAttribute('lang')) || '';
    }
    var WORDS = wordsFor(pageLang());
    var LIBRARIES = ${JSON.stringify(ARTIFACT_LIBRARY_URLS)};
    var READY = 'data-g-ready';
    var NUMBER = /^[-+−~≈]?\\s?[$€£¥₽]?\\s?\\d[\\d\\s,.]*(?:%|‰|[kKmMbBxх×]|ms|s|h|[$€£¥₽])?$/;
    var uid = 0;

    function part(tag, name, text) {
      var node = document.createElement(tag);
      if (name) node.setAttribute('data-g', name);
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    }
    function attr(node, name) {
      var value = node.getAttribute(name);
      return value === null ? '' : value.trim();
    }
    function moveChildren(from, to) {
      while (from.firstChild) to.appendChild(from.firstChild);
      return to;
    }
    function ownChildren(node, tag) {
      return Array.prototype.filter.call(node.children, function (child) {
        return child.localName === tag;
      });
    }
    function nextId(prefix) {
      uid += 1;
      return 'g-' + prefix + '-' + uid;
    }
    // A native title attribute would show its text again as a tooltip.
    function takeTitle(node) {
      var title = attr(node, 'title');
      if (node.hasAttribute('title')) {
        node.setAttribute('data-g-title', title);
        node.removeAttribute('title');
      }
      return title;
    }

    // A component's library, from the pinned build, when the page has not loaded it.
    var loads = {};
    function library(name, done) {
      if (window[name]) {
        done(null);
        return;
      }
      var url = LIBRARIES[name];
      var entry = loads[url];
      if (!entry) {
        entry = loads[url] = { waiting: [], result: undefined };
        var script = document.createElement('script');
        script.src = url;
        script.onload = function () {
          settle(entry, window[name] ? null : new Error(url));
        };
        script.onerror = function () {
          settle(entry, new Error(url));
        };
        (document.head || root).appendChild(script);
      }
      if (entry.result !== undefined) done(entry.result);
      else entry.waiting.push(done);
    }
    function settle(entry, result) {
      entry.result = result;
      var waiting = entry.waiting;
      entry.waiting = [];
      waiting.forEach(function (done) {
        attempt('a component', function () {
          done(result);
        });
      });
    }

    function upgradeStat(node) {
      var value = attr(node, 'value');
      var label = attr(node, 'label');
      if (value === '' && label === '') return;
      var delta = attr(node, 'delta');
      var note = attr(node, 'note');
      node.textContent = '';
      if (label) node.appendChild(part('span', 'label', label));
      node.appendChild(part('span', 'value', value));
      if (delta) node.appendChild(part('span', 'delta', delta));
      if (note) node.appendChild(part('span', 'note', note));
      if (value.length > 9) node.setAttribute('data-g-long', '');
    }

    function headerRow(table) {
      if (table.tHead && table.tHead.rows.length > 0) return table.tHead.rows[table.tHead.rows.length - 1];
      var first = table.rows[0];
      if (!first || first.cells.length === 0) return null;
      for (var i = 0; i < first.cells.length; i++) {
        if (first.cells[i].tagName !== 'TH') return null;
      }
      return first;
    }

    function upgradeTable(box) {
      var table = box.querySelector('table');
      if (!table) return;
      var scroll = part('div', 'scroll');
      table.parentNode.insertBefore(scroll, table);
      scroll.appendChild(table);
      var head = headerRow(table);
      var labels = [];
      if (head) {
        for (var h = 0; h < head.cells.length; h++) labels.push((head.cells[h].textContent || '').replace(/\\s+/g, ' ').trim());
      }
      var rows = Array.prototype.filter.call(table.rows, function (row) {
        return row !== head && !(row.parentNode && row.parentNode.localName === 'thead');
      });
      var numbers = [];
      var words = [];
      rows.forEach(function (row) {
        for (var i = 0; i < row.cells.length; i++) {
          var cell = row.cells[i];
          if (i === 0) cell.setAttribute('data-g-key', '');
          if (labels[i]) cell.setAttribute('data-g-label', labels[i]);
          var text = (cell.textContent || '').trim();
          if (text === '') continue;
          if (NUMBER.test(text)) numbers[i] = (numbers[i] || 0) + 1;
          else words[i] = true;
        }
      });
      for (var column = 1; column < numbers.length; column++) {
        if (!numbers[column] || words[column]) continue;
        rows.concat(head ? [head] : []).forEach(function (row) {
          if (row.cells[column]) row.cells[column].setAttribute('data-g-num', '');
        });
      }
      if (rows.length === 0) {
        box.setAttribute('data-g-empty', '');
        box.appendChild(part('div', 'note', WORDS.noRows));
      }
      fitBox(box);
      scroll.addEventListener('scroll', function () {
        showCue(box);
      }, { passive: true });
      if (typeof ResizeObserver === 'function') {
        var width = box.clientWidth;
        new ResizeObserver(function () {
          if (box.clientWidth === width) return;
          width = box.clientWidth;
          fitBox(box);
        }).observe(box);
      }
    }

    // A table that fits stays a table. One that does not becomes a card per row,
    // or, marked matrix, scrolls sideways with its first column pinned and a
    // line saying how many columns are out of sight.
    function fitBox(box) {
      var scroll = box.querySelector('[data-g="scroll"]');
      var table = scroll && scroll.querySelector('table');
      if (!table || box.clientWidth === 0) return;
      box.removeAttribute('data-g-mode');
      box.removeAttribute('data-g-wrap');
      box.removeAttribute('data-g-end');
      var cue = box.querySelector('[data-g="cue"]');
      if (cue) cue.remove();
      if (table.scrollWidth <= scroll.clientWidth + 1) return;
      if (!box.hasAttribute('matrix') || box.hasAttribute('data-g-empty')) {
        box.setAttribute('data-g-mode', 'cards');
        return;
      }
      box.setAttribute('data-g-mode', 'scroll');
      var first = table.rows[0] && table.rows[0].cells[0];
      if (first && first.offsetWidth > box.clientWidth * 0.4) box.setAttribute('data-g-wrap', '');
      box.appendChild(part('div', 'cue'));
      showCue(box);
    }

    function showCue(box) {
      var cue = box.querySelector('[data-g="cue"]');
      var scroll = box.querySelector('[data-g="scroll"]');
      var table = scroll && scroll.querySelector('table');
      if (!cue || !table || !table.rows[0]) return;
      var edge = scroll.getBoundingClientRect().right + 1;
      var cells = table.rows[0].cells;
      var hidden = 0;
      for (var i = 0; i < cells.length; i++) {
        if (cells[i].getBoundingClientRect().right > edge) hidden++;
      }
      cue.textContent = hidden > 0 ? WORDS.more(hidden) : '';
      cue.hidden = hidden === 0;
      if (hidden === 0) box.setAttribute('data-g-end', '');
      else box.removeAttribute('data-g-end');
    }

    function upgradeTabs(node) {
      var panels = ownChildren(node, 'g-tab');
      if (panels.length === 0) return;
      var list = part('div', 'tablist');
      list.setAttribute('role', 'tablist');
      if (attr(node, 'label')) list.setAttribute('aria-label', attr(node, 'label'));
      var tabs = panels.map(function (panel, i) {
        var tab = part('button', null, attr(panel, 'label') || String(i + 1));
        tab.type = 'button';
        tab.id = nextId('tab');
        tab.setAttribute('role', 'tab');
        if (!panel.id) panel.id = nextId('panel');
        tab.setAttribute('aria-controls', panel.id);
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tab.id);
        tab.addEventListener('click', function () {
          select(i, false);
        });
        list.appendChild(tab);
        return tab;
      });
      function select(index, focus) {
        tabs.forEach(function (tab, i) {
          var on = i === index;
          tab.setAttribute('aria-selected', String(on));
          tab.tabIndex = on ? 0 : -1;
          panels[i].hidden = !on;
        });
        var shown = tabs[index].getBoundingClientRect();
        var strip = list.getBoundingClientRect();
        if (shown.left < strip.left || shown.right > strip.right) list.scrollLeft += shown.left - strip.left - 16;
        if (focus) tabs[index].focus();
      }
      list.addEventListener('keydown', function (event) {
        var at = tabs.indexOf(document.activeElement);
        if (at < 0) return;
        var next = event.key === 'ArrowRight' ? (at + 1) % tabs.length
          : event.key === 'ArrowLeft' ? (at - 1 + tabs.length) % tabs.length
          : event.key === 'Home' ? 0
          : event.key === 'End' ? tabs.length - 1
          : -1;
        if (next < 0) return;
        event.preventDefault();
        select(next, true);
      });
      node.insertBefore(list, node.firstChild);
      var initial = 0;
      panels.forEach(function (panel, i) {
        if (panel.hasAttribute('selected')) initial = i;
      });
      select(initial, false);
      function more() {
        if (list.scrollLeft + list.clientWidth < list.scrollWidth - 1) node.setAttribute('data-g-over', '');
        else node.removeAttribute('data-g-over');
      }
      list.addEventListener('scroll', more, { passive: true });
      if (typeof ResizeObserver === 'function') new ResizeObserver(more).observe(list);
      more();
    }

    function upgradeStep(node) {
      var index = node.parentElement ? ownChildren(node.parentElement, 'g-step').indexOf(node) : 0;
      var state = attr(node, 'state');
      var title = takeTitle(node);
      var detail = moveChildren(node, part('div', 'detail'));
      var body = part('div', 'body');
      if (title) body.appendChild(part('span', 'title', title));
      if ((detail.textContent || '').trim() !== '' || detail.children.length > 0) body.appendChild(detail);
      var mark = part('span', 'mark', state === 'done' ? '✓' : String(index + 1));
      mark.setAttribute('aria-hidden', 'true');
      node.appendChild(mark);
      node.appendChild(body);
      if (state === 'now') node.setAttribute('aria-current', 'step');
    }

    function upgradeDetails(node) {
      var details = document.createElement('details');
      var summary = document.createElement('summary');
      summary.textContent = attr(node, 'summary');
      details.appendChild(summary);
      details.appendChild(moveChildren(node, part('div', 'body')));
      if (node.hasAttribute('open')) details.open = true;
      node.appendChild(details);
    }

    function upgradeColumn(node) {
      var title = takeTitle(node);
      var items = ownChildren(node, 'g-item');
      var empty = node.children.length === 0 && (node.textContent || '').trim() === '';
      var head = part('div', 'head');
      head.appendChild(part('span', null, title));
      head.appendChild(part('span', null, String(items.length)));
      node.insertBefore(head, node.firstChild);
      if (empty) node.appendChild(part('div', 'empty', WORDS.empty));
    }

    function upgradeProgress(node) {
      var max = parseFloat(attr(node, 'max'));
      if (!(max > 0)) max = 100;
      var value = parseFloat(attr(node, 'value'));
      if (!isFinite(value)) value = 0;
      var share = Math.max(0, Math.min(1, value / max));
      var label = part('div', 'label');
      label.appendChild(part('span', null, attr(node, 'label')));
      label.appendChild(part('span', null, attr(node, 'note') || Math.round(share * 100) + '%'));
      var bar = part('div', 'bar');
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(max));
      bar.setAttribute('aria-valuenow', String(value));
      if (attr(node, 'label')) bar.setAttribute('aria-label', attr(node, 'label'));
      var fill = part('span', 'fill');
      fill.style.width = share * 100 + '%';
      bar.appendChild(fill);
      node.textContent = '';
      node.appendChild(label);
      node.appendChild(bar);
    }

    function upgradeChart(node) {
      var source = node.querySelector('script[type="application/json"]');
      var option = null;
      try {
        option = source ? JSON.parse(source.textContent || '') : null;
      } catch (err) {
        option = null;
      }
      var height = parseInt(attr(node, 'height'), 10);
      var canvas = part('div', 'canvas');
      canvas.style.height = (height > 0 ? height : 240) + 'px';
      canvas.setAttribute('role', 'img');
      var named = option && option.title && !Array.isArray(option.title) ? option.title.text : '';
      var label = attr(node, 'label') || (typeof named === 'string' ? named : '');
      if (label) canvas.setAttribute('aria-label', label);
      node.appendChild(canvas);
      function fail() {
        var state = part('div', 'state', WORDS.chartFailed);
        state.style.height = canvas.style.height;
        canvas.replaceWith(state);
      }
      if (!option || typeof option !== 'object') {
        fail();
        return;
      }
      library('echarts', function (failed) {
        if (failed) fail();
        else chart(canvas, option);
      });
    }

    function upgradeCallout(node) {
      if (!node.children.length && !(node.textContent || '').trim()) node.textContent = '';
    }

    function copyText(text, button, pre) {
      function said(word) {
        button.textContent = word;
        setTimeout(function () {
          button.textContent = WORDS.copy;
        }, 1600);
      }
      function select() {
        var range = document.createRange();
        range.selectNodeContents(pre);
        var selection = window.getSelection();
        if (selection) {
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
      function fallback() {
        select();
        var copied = false;
        try {
          copied = document.execCommand('copy');
        } catch (err) {
          copied = false;
        }
        said(copied ? WORDS.copied : WORDS.copyFailed);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          said(WORDS.copied);
        }, fallback);
      } else {
        fallback();
      }
    }

    function upgradeCode(node) {
      var text = (node.textContent || '').replace(/^\\r?\\n/, '').replace(/\\s+$/, '');
      var lang = attr(node, 'lang');
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      if (lang) code.className = 'language-' + lang;
      code.textContent = text;
      pre.appendChild(code);
      var copy = part('button', 'copy', WORDS.copy);
      copy.type = 'button';
      copy.addEventListener('click', function () {
        copyText(text, copy, pre);
      });
      node.textContent = '';
      node.appendChild(pre);
      node.appendChild(copy);
      if (!lang || /^(text|plain|txt)$/i.test(lang)) return;
      library('hljs', function (failed) {
        if (!failed && window.hljs.highlightElement) window.hljs.highlightElement(code);
      });
    }

    var drawing = false;
    function upgradeDiagram(node) {
      var source = (node.textContent || '').trim();
      var room = node.offsetHeight;
      var pre = document.createElement('pre');
      pre.textContent = source;
      node.textContent = '';
      node.appendChild(pre);
      function fail() {
        var state = part('div', 'state', WORDS.diagramFailed);
        state.style.height = Math.max(room, 160) + 'px';
        node.textContent = '';
        node.appendChild(state);
      }
      library('mermaid', function (failed) {
        if (failed) {
          fail();
          return;
        }
        if (typeof window.mermaid.parse !== 'function') {
          pre.className = 'mermaid';
          draw();
          return;
        }
        var parsed;
        try {
          parsed = window.mermaid.parse(source);
        } catch (err) {
          fail();
          return;
        }
        Promise.resolve(parsed).then(function (ok) {
          if (ok === false) {
            fail();
            return;
          }
          pre.className = 'mermaid';
          draw();
        }, fail);
      });
      function draw() {
        if (drawing) return;
        drawing = true;
        setTimeout(function () {
          drawing = false;
          attempt('mermaid', function () {
            renderMermaid(theme());
          });
        }, 0);
      }
    }

    function fillAnswer(name) {
      if (!name || !Object.prototype.hasOwnProperty.call(answers, name)) return;
      restoring = true;
      try {
        writeControls(controlsNamed(name), answers[name]);
      } finally {
        restoring = false;
      }
    }

    function upgradeChoice(node) {
      var name = attr(node, 'name');
      var group = nextId('choice');
      var set = document.createElement('fieldset');
      if (attr(node, 'label')) set.appendChild(part('legend', null, attr(node, 'label')));
      ownChildren(node, 'option').forEach(function (option) {
        var row = part('label', 'option');
        var input = document.createElement('input');
        input.type = node.hasAttribute('multiple') ? 'checkbox' : 'radio';
        input.name = group;
        var value = option.getAttribute('value');
        input.value = value === null ? (option.textContent || '').trim() : value;
        if (name) input.setAttribute('data-geniro-answer', name);
        if (option.hasAttribute('disabled')) input.disabled = true;
        row.appendChild(input);
        row.appendChild(moveChildren(option, part('span', 'text')));
        set.appendChild(row);
        option.remove();
      });
      node.insertBefore(set, node.firstChild);
      fillAnswer(name);
    }

    function upgradeField(node) {
      var name = attr(node, 'name');
      var type = attr(node, 'type');
      var field = part('label', 'field');
      field.appendChild(part('span', 'label', attr(node, 'label')));
      var control = document.createElement(type === 'textarea' ? 'textarea' : 'input');
      if (type !== 'textarea') control.type = type === 'number' ? 'number' : 'text';
      if (attr(node, 'placeholder')) control.placeholder = attr(node, 'placeholder');
      if (name) control.setAttribute('data-geniro-answer', name);
      field.appendChild(control);
      node.textContent = '';
      node.appendChild(field);
      fillAnswer(name);
    }

    function upgradeButton(node) {
      var href = attr(node, 'href');
      var inner = document.createElement(href ? 'a' : 'button');
      if (href) inner.setAttribute('href', href);
      else inner.type = 'button';
      if (attr(node, 'open')) inner.setAttribute('data-geniro-open', attr(node, 'open'));
      if (attr(node, 'name')) {
        inner.setAttribute('data-geniro-answer', attr(node, 'name'));
        if (node.hasAttribute('value')) inner.setAttribute('value', node.getAttribute('value'));
      }
      node.appendChild(moveChildren(node, inner));
    }

    function upgradeOption(node) {
      var title = takeTitle(node);
      if (!title && !node.hasAttribute('pick')) return;
      var head = part('div', 'title');
      if (title) head.appendChild(part('span', null, title));
      if (node.hasAttribute('pick')) {
        var badge = document.createElement('g-badge');
        badge.setAttribute('tone', 'success');
        badge.textContent = attr(node, 'pick') || WORDS.pick;
        head.appendChild(badge);
      }
      node.insertBefore(head, node.firstChild);
    }

    // A g-custom block's own <style> is held off until its rules are scoped to
    // the block, so it never styles the page around it.
    var PAGE_SELECTOR = /^(?:(?::root|html)(?![\\w-]))?\\s*(?:>\\s*)?(?:body(?![\\w-]))?/;
    function selectors(text) {
      var found = [];
      var depth = 0;
      var start = 0;
      var quote = '';
      for (var i = 0; i < text.length; i++) {
        var c = text.charAt(i);
        if (quote) {
          if (c === '\\\\') i++;
          else if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (c === ',' && depth === 0) {
          found.push(text.slice(start, i).trim());
          start = i + 1;
        }
      }
      found.push(text.slice(start).trim());
      return found.filter(Boolean);
    }
    function scoped(text, scope) {
      return selectors(text).map(function (one) {
        var lead = PAGE_SELECTOR.exec(one)[0];
        if (lead.replace(/[\\s>]/g, '') === '') return scope + ' ' + one;
        var rest = one.slice(lead.length);
        return rest === '' || !/[\\s>]$/.test(lead) ? scope + rest : scope + ' ' + rest;
      }).join(', ');
    }
    function scopeRules(rules, scope) {
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        if (typeof CSSStyleRule === 'function' && rule instanceof CSSStyleRule) {
          rule.selectorText = scoped(rule.selectorText, scope);
        } else if (rule.cssRules && !(typeof CSSKeyframesRule === 'function' && rule instanceof CSSKeyframesRule)) {
          scopeRules(rule.cssRules, scope);
        }
      }
    }
    function holdStyle(style) {
      if (style.hasAttribute('data-g-held') || style.hasAttribute('data-g-scoped')) return;
      style.setAttribute('data-g-held', style.getAttribute('media') || '');
      style.setAttribute('media', 'not all');
    }
    function holdIn(node) {
      if (node.nodeType !== 1) return;
      if (node.localName === 'style') {
        if (node.parentElement && node.parentElement.closest('g-custom')) holdStyle(node);
        return;
      }
      var inside = node.querySelectorAll('g-custom style');
      for (var i = 0; i < inside.length; i++) holdStyle(inside[i]);
    }
    function scopeStyles(node) {
      var scope = 'g-custom[data-g-scope="' + node.getAttribute('data-g-scope') + '"]';
      var styles = node.querySelectorAll('style');
      for (var i = 0; i < styles.length; i++) {
        var style = styles[i];
        if (style.closest('g-custom') !== node || style.hasAttribute('data-g-scoped')) continue;
        style.setAttribute('data-g-scoped', '');
        if (style.sheet) {
          scopeRules(style.sheet.cssRules, scope);
          style.textContent = Array.prototype.map.call(style.sheet.cssRules, function (rule) {
            return rule.cssText;
          }).join('\\n');
        }
        var media = style.getAttribute('data-g-held');
        style.removeAttribute('data-g-held');
        if (media) style.setAttribute('media', media);
        else style.removeAttribute('media');
      }
    }
    var scopes = 0;
    function upgradeCustom(node) {
      scopes += 1;
      node.setAttribute('data-g-scope', String(scopes));
      scopeStyles(node);
      if (attr(node, 'label')) node.insertBefore(part('span', 'tag', attr(node, 'label')), node.firstChild);
    }

    var UPGRADES = [
      ['g-custom', upgradeCustom],
      ['g-tabs', upgradeTabs],
      ['g-callout', upgradeCallout],
      ['g-stat', upgradeStat],
      ['g-step', upgradeStep],
      ['g-details', upgradeDetails],
      ['g-column', upgradeColumn],
      ['g-progress', upgradeProgress],
      ['g-option', upgradeOption],
      ['g-choice', upgradeChoice],
      ['g-field', upgradeField],
      ['g-button', upgradeButton],
      ['g-code', upgradeCode],
      ['g-diagram', upgradeDiagram],
      ['g-chart', upgradeChart],
      ['g-table', upgradeTable]
    ];
    function upgradeAll() {
      UPGRADES.forEach(function (entry) {
        var found = document.querySelectorAll(entry[0] + ':not([' + READY + '])');
        for (var i = 0; i < found.length; i++) {
          var node = found[i];
          node.setAttribute(READY, '');
          attempt(entry[0], function () {
            entry[1](node);
          });
        }
      });
    }

    var parsed = false;
    var queued = false;
    if (typeof MutationObserver === 'function') {
      new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          for (var j = 0; j < records[i].addedNodes.length; j++) holdIn(records[i].addedNodes[j]);
        }
        if (!parsed || queued) return;
        queued = true;
        setTimeout(function () {
          queued = false;
          upgradeAll();
        }, 0);
      }).observe(root, { childList: true, subtree: true });
    }
    ready(function () {
      parsed = true;
      WORDS = wordsFor(pageLang());
      upgradeAll();
    });
  })();`;
}

/**
 * How code looks: inline code, a block, and highlight.js's token colours. Part
 * of the kit, and made binding on every page but a prototype by the house style
 * (`artifact-page.ts`), since a highlight theme loaded from a CDN cannot be
 * read or rewritten.
 */
export const ARTIFACT_CODE_STYLE = `
:where(code, kbd, pre:not(.mermaid), .g-mono) { font-family: ${themeVar('font-mono')}; }
:where(:not(pre) > code) { font-size: 0.92em; padding: 1px 4px; border-radius: 4px; background: color-mix(in srgb, ${themeVar('fg')} 10%, transparent); }
:where(pre:not(.mermaid)) { padding: 12px; overflow-x: auto; font-size: 12.5px; line-height: 1.5; background: ${themeVar('subtle')}; border-radius: ${themeVar('radius')}; }
:where(pre.mermaid) { margin: 0; overflow-x: auto; background: transparent; }
:where(.hljs-comment, .hljs-quote) { color: ${themeVar('muted')}; font-style: italic; }
:where(.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-type) { color: ${themeVar('chart-4')}; }
:where(.hljs-string, .hljs-regexp, .hljs-addition) { color: ${themeVar('chart-2')}; }
:where(.hljs-number, .hljs-literal, .hljs-symbol) { color: ${themeVar('chart-1')}; }
:where(.hljs-title, .hljs-section, .hljs-function) { color: ${themeVar('chart-3')}; }
:where(.hljs-attr, .hljs-attribute, .hljs-variable, .hljs-template-variable) { color: ${themeVar('chart-5')}; }
:where(.hljs-deletion) { color: ${themeVar('danger')}; }
:where(code.hljs, pre code.hljs) { padding: 0; background: transparent; color: inherit; }
`.trim();

/**
 * The component kit: a handful of classes that make a page look like part of
 * the app with no CSS of its own — cards, stat tiles, badges, tables, a kanban
 * board, buttons — plus a highlight.js palette taken from the chart tokens.
 *
 * Every selector is wrapped in `:where()`, which has ZERO specificity, and
 * {@link withArtifactRuntime} puts the whole kit in a cascade layer of its own,
 * so the page's own CSS wins whatever order the two arrive in — and so do
 * Tailwind's utilities, which live in a layer declared after it.
 *
 * The ONE exception is the edge margins inside a kit box (`g-card`,
 * `g-callout`, `g-step-body`, `g-disclosure-body`): those are `!important`, so
 * a page's own `h3 { margin: 24px 0 8px }` cannot push the first heading away
 * from its box's top or its step number — the misalignment a survey of agents'
 * pages found where a heading came first in a padded box. A page opts in to it
 * only by using the class.
 */
export const ARTIFACT_KIT_STYLE = `
:where(.g-card) { background: ${themeVar('surface')}; border: 1px solid ${themeVar('border')}; border-radius: ${themeVar('radius')}; padding: 16px; min-width: 0; }
:where(.g-card-title) { margin: 0 0 12px; font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
:where(.g-muted) { color: ${themeVar('muted')}; }
:where(.g-grid) { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
:where(.g-row) { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
:where(.g-stat) { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; background: ${themeVar('surface')}; border: 1px solid ${themeVar('border')}; border-radius: ${themeVar('radius')}; min-width: 0; }
:where(.g-stat-label) { font-size: 12px; color: ${themeVar('muted')}; }
:where(.g-stat-value) { font-size: 22px; font-weight: 600; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
:where(.g-delta) { font-size: 12px; color: ${themeVar('muted')}; font-variant-numeric: tabular-nums; }
:where(.g-delta-good) { color: ${themeVar('success')}; }
:where(.g-delta-bad) { color: ${themeVar('danger')}; }
:where(.g-badge) { display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; border-radius: 999px; font-size: 11px; font-weight: 500; line-height: 20px; white-space: nowrap; background: ${themeVar('subtle')}; color: ${themeVar('muted')}; }
:where(.g-badge-success) { background: color-mix(in srgb, ${themeVar('success')} 15%, transparent); color: ${themeVar('success')}; }
:where(.g-badge-warning) { background: color-mix(in srgb, ${themeVar('warning')} 15%, transparent); color: ${themeVar('warning')}; }
:where(.g-badge-danger) { background: color-mix(in srgb, ${themeVar('danger')} 15%, transparent); color: ${themeVar('danger')}; }
:where(.g-badge-info) { background: color-mix(in srgb, ${themeVar('primary')} 15%, transparent); color: ${themeVar('primary')}; }
:where(.g-table-wrap) { overflow-x: auto; }
:where(.g-table) { width: 100%; border-collapse: collapse; font-size: 13px; }
:where(.g-table th) { text-align: left; font-size: 12px; font-weight: 500; color: ${themeVar('muted')}; padding: 8px 10px; border-bottom: 1px solid ${themeVar('border')}; white-space: nowrap; }
:where(.g-table td) { padding: 8px 10px; border-bottom: 1px solid ${themeVar('border')}; vertical-align: top; }
:where(.g-table tr:last-child td) { border-bottom: 0; }
:where(.g-num) { text-align: right; font-variant-numeric: tabular-nums; }
:where(.g-kanban) { display: grid; gap: 12px; grid-auto-flow: column; grid-auto-columns: minmax(220px, 1fr); overflow-x: auto; }
:where(.g-kanban-col) { display: flex; flex-direction: column; gap: 8px; padding: 10px; min-width: 0; background: ${themeVar('subtle')}; border-radius: ${themeVar('radius')}; }
:where(.g-kanban-head) { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: ${themeVar('muted')}; }
:where(.g-kanban-list) { display: flex; flex-direction: column; gap: 8px; min-height: 40px; }
:where(.g-kanban-card) { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 10px; font-size: 13px; background: ${themeVar('surface')}; border: 1px solid ${themeVar('border')}; border-radius: calc(${themeVar('radius')} - 2px); cursor: grab; }
:where(.sortable-ghost) { opacity: 0.4; }
:where(.g-callout) { padding: 12px 14px; background: ${themeVar('surface')}; border: 1px solid ${themeVar('border')}; border-left: 3px solid ${themeVar('primary')}; border-radius: ${themeVar('radius')}; min-width: 0; }
:where(.g-callout-success) { border-left-color: ${themeVar('success')}; }
:where(.g-callout-warning) { border-left-color: ${themeVar('warning')}; }
:where(.g-callout-danger) { border-left-color: ${themeVar('danger')}; }
:where(.g-step) { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 12px; align-items: baseline; }
:where(.g-step + .g-step) { margin-top: 24px; }
:where(.g-step-num) { position: relative; top: -1.5px; display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 999px; background: ${themeVar('primary')}; color: ${themeVar('primary-fg')}; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
:where(.g-step-body) { min-width: 0; }
:where(.g-disclosure) { background: ${themeVar('surface')}; border: 1px solid ${themeVar('border')}; border-radius: ${themeVar('radius')}; min-width: 0; }
:where(.g-disclosure + .g-disclosure) { margin-top: 8px; }
:where(.g-disclosure > summary) { padding: 10px 14px; font-weight: 600; }
:where(.g-disclosure[open] > summary) { border-bottom: 1px solid ${themeVar('border')}; }
:where(.g-disclosure-body) { padding: 12px 14px; }
:where(.g-card, .g-callout, .g-step-body, .g-disclosure-body) > :where(:first-child) { margin-top: 0 !important; }
:where(.g-card, .g-callout, .g-step-body, .g-disclosure-body) > :where(:last-child) { margin-bottom: 0 !important; }
:where(.g-kv) { display: grid; grid-template-columns: fit-content(40%) minmax(0, 1fr); gap: 6px 16px; margin: 0; }
:where(.g-kv dt) { color: ${themeVar('muted')}; font-weight: 400; }
:where(.g-kv dd) { margin: 0; min-width: 0; }
:where(.g-nowrap) { white-space: nowrap; }
:where(.g-btn) { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; font: inherit; font-size: 13px; font-weight: 500; border-radius: calc(${themeVar('radius')} - 2px); border: 1px solid transparent; background: ${themeVar('primary')}; color: ${themeVar('primary-fg')}; cursor: pointer; }
:where(.g-btn-secondary) { background: ${themeVar('surface')}; color: ${themeVar('fg')}; border-color: ${themeVar('border')}; }
:where(.g-btn:focus-visible, .g-kanban-card:focus-visible) { outline: 2px solid ${themeVar('primary')}; outline-offset: 2px; }
:where(svg.lucide) { width: 1em; height: 1em; flex: none; }
${ARTIFACT_CODE_STYLE}
`.trim();

/**
 * The cascade-layer order the kit is placed in. Tailwind v4 declares `theme,
 * base, components, utilities`; stating the whole order FIRST puts the kit
 * above Tailwind's reset and below its utilities, so `class="g-card p-2"` takes
 * the `p-2`. `geniro-base` is the frame wrapper's own floor (body padding, the
 * link colour), BELOW the kit, so `<a class="g-btn">` keeps the button's text
 * colour. `geniro-elements` (how a bare `h2`, `table` or `summary` looks) is
 * the lowest of all, under Tailwind's preflight, so a Tailwind page keeps the
 * reset its utilities assume. Without Tailwind its layers are simply empty, and
 * any CSS the page writes outside a layer outranks all of them.
 *
 * `geniro-house` comes FIRST and holds only `!important` declarations, which
 * rank in reverse: the earliest layer's important beats everything the page
 * writes, so the house style (`artifact-page.ts`) holds on every page.
 *
 * TWIN PARSER: `ARTIFACT_LAYER_ORDER` in
 * `apps/ui/src/renderer/chats/artifact-export.ts` restates this for the saved
 * file, whose theme block comes first; its spec reads this file.
 */
export const ARTIFACT_LAYER_ORDER =
  '@layer geniro-house, geniro-elements, theme, base, geniro-base, geniro, components, utilities;';

/**
 * Tailwind v4's browser build reads every `<style type="text/tailwindcss">` in
 * the document, so this maps the geniro tokens onto utilities (`bg-surface`,
 * `text-muted`, `border-border`, `text-chart-2`, …). The browser itself ignores
 * a style element of that type, so a page that loads no Tailwind pays nothing.
 */
export const ARTIFACT_TAILWIND_THEME = `
@theme inline {
${(
  [
    ['color-fg', 'fg'],
    ['color-muted', 'muted'],
    ['color-bg', 'bg'],
    ['color-surface', 'surface'],
    ['color-subtle', 'subtle'],
    ['color-border', 'border'],
    ['color-primary', 'primary'],
    ['color-primary-fg', 'primary-fg'],
    ['color-success', 'success'],
    ['color-warning', 'warning'],
    ['color-danger', 'danger'],
    ['color-chart-1', 'chart-1'],
    ['color-chart-2', 'chart-2'],
    ['color-chart-3', 'chart-3'],
    ['color-chart-4', 'chart-4'],
    ['color-chart-5', 'chart-5'],
    ['font-sans', 'font'],
    ['font-mono', 'font-mono'],
  ] satisfies [string, string][]
)
  .map(([tailwind, geniro]) => `  --${tailwind}: ${themeVar(geniro)};`)
  .join('\n')}
}
`.trim();

/**
 * Where geniro's runtime block goes: right after the document's own `<head>`
 * tag, ahead of every script the page carries, so `geniro.chart` exists by the
 * time the page's code calls it.
 *
 * The head tag is trusted only when no `<script` or `<style` comes before it
 * and it is not inside a still-open comment — the text `<head>` can also sit
 * inside a script, a stylesheet or a comment, and splicing there would cut that
 * element in two or put the runtime inside the comment.
 */
const HEAD_OPEN = /<head(?:\s[^>]*)?>/i;
const BEFORE_HEAD_HAZARD = /<script|<style/i;
const DOCTYPE = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i;

/** Whether `text` ends inside an HTML comment it opened and never closed. */
function inOpenComment(text: string): boolean {
  return text.lastIndexOf('<!--') > text.lastIndexOf('-->');
}

/**
 * The agent's document with geniro's runtime, kit and Tailwind bridge in front
 * of it. `components` is the components sheet (`ARTIFACT_COMPONENT_STYLE`) for a
 * version of the new format, which then also gets the runtime's component pass;
 * null keeps a legacy version's blocks byte for byte.
 */
export function withArtifactRuntime(
  html: string,
  kind: ArtifactKind | null = null,
  components: string | null = null,
): string {
  const kit =
    components === null
      ? ARTIFACT_KIT_STYLE
      : `${ARTIFACT_KIT_STYLE}\n${components}`;
  return atHeadStart(
    html,
    `<style data-geniro="kit">${ARTIFACT_LAYER_ORDER}\n@layer geniro {\n${kit}\n}</style>` +
      `<style type="text/tailwindcss" data-geniro="tailwind">${ARTIFACT_TAILWIND_THEME}</style>` +
      `<script data-geniro="runtime">${artifactRuntimeScript(kind, components === null ? 'legacy' : 'components')}</script>`,
  );
}

/** `block` placed where {@link withArtifactRuntime} places the runtime. */
export function atHeadStart(html: string, block: string): string {
  const head = HEAD_OPEN.exec(html);
  const before = head === null ? '' : html.slice(0, head.index);
  if (
    head !== null &&
    !BEFORE_HEAD_HAZARD.test(before) &&
    !inOpenComment(before)
  ) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}${block}${html.slice(at)}`;
  }
  // After a doctype rather than before it: anything ahead of the doctype puts
  // the page in quirks mode.
  const doctype = DOCTYPE.exec(html);
  if (doctype !== null) {
    const at = doctype[0].length;
    return `${html.slice(0, at)}${block}${html.slice(at)}`;
  }
  return `${block}${html}`;
}
