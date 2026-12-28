import type { ArtifactKind } from '../chat.types';
import { ARTIFACT_COMPONENT_STYLE } from './artifact-components';
import {
  ARTIFACT_IMAGE_FILE,
  ARTIFACT_IMAGES_DIR,
  ARTIFACT_MEDIA_DIR,
  ARTIFACT_MEDIA_FILE,
  type ArtifactImageMediaType,
  mapStoredImageSources,
  mapStoredMediaSources,
} from './artifact-html-images';
import {
  ARTIFACT_COMPONENTS_PALETTE_SCRIPT,
  ARTIFACT_PALETTE_SCRIPT,
} from './artifact-palette';
import {
  ARTIFACT_ANSWER_EVENT,
  ARTIFACT_ANSWERS_EVENT,
  ARTIFACT_BREAK_STYLE,
  ARTIFACT_CODE_STYLE,
  ARTIFACT_TABLE_STYLE,
  ARTIFACT_THEME_EVENT,
  type ArtifactFormat,
  takesHouseStyle,
  themeVar,
  withArtifactRuntime,
} from './artifact-runtime';

/**
 * The Content-Security-Policy the artifact page carries as its OWN response
 * header — the thing that makes agent-authored script safe to run at all.
 *
 * This is NOT the renderer's policy and does not inherit from it. A framed
 * document's policy comes from its own response headers, which is precisely why
 * the page is served over loopback rather than put in an `<iframe srcdoc>`: a
 * srcdoc document INHERITS the embedder's policy, and the app's is
 * `default-src 'self'` with no `script-src`, so the agent's script would simply
 * never run.
 *
 * `default-src 'none'` is the base: no fetch, no XHR, no WebSocket, no remote
 * image, no beacon, no frame. The two `'unsafe-inline'` grants are what the
 * feature IS — an agent writes one file, so its style and script are inline by
 * construction.
 *
 * The one way OUT is a fixed list of public library CDNs — scripts,
 * stylesheets and fonts only — plus Google Fonts. That is what lets a page draw
 * with ECharts, Mermaid or Tailwind instead of hand-rolled SVG, and it is the
 * list Claude Code's own artifacts allow, so an agent's habits carry over. The
 * price is that such a page does not work offline, which is the user's call.
 * It opens no channel to talk BACK: script still cannot `fetch`, and a library
 * from a CDN runs under the same `connect-src` silence as the page's own code.
 * The page URL carries the per-artifact key, which is why the route also sends
 * `Referrer-Policy: no-referrer` — without it every CDN request would log it.
 * The hosts are spelled out in each directive rather than shared through a
 * constant because the twin parser reads string literals.
 *
 * `frame-ancestors` is deliberately ABSENT. The embedder is this app's own
 * renderer, whose origin is `file://` in a packaged build and a dev-server URL
 * under `pnpm dev`; naming either would break the other, and a wrong value
 * breaks the feature outright rather than degrading. What actually keeps the
 * page private is the per-artifact key — 256 bits, minted by the store, never
 * in argv or a log — so a page that cannot be addressed cannot be framed.
 *
 * `base-uri` and `form-action` are pinned to `'none'` because `default-src`
 * does not cover them: without the first, a `<base>` tag could re-point every
 * relative URL in the document, and without the second a form could POST the
 * page's contents somewhere even though script cannot.
 *
 * This is the PORTABLE policy: the one a shared page's envelope and a saved file
 * carry too, where the page's own origin is a bucket's host or a file. The app's
 * framed page is served under {@link ARTIFACT_SERVED_PAGE_CSP}, this plus its
 * media.
 *
 * TWIN PARSER: `ARTIFACT_FILE_CSP` in
 * `apps/ui/src/renderer/chats/artifact-export.ts` restates this policy as the
 * `<meta>` a SAVED copy of the page carries — a file has no response header,
 * and the renderer cannot import daemon source. A directive changed here must
 * change there; `artifact-export.spec.ts` reads this array out of this file
 * and fails when the two disagree, so keep it one string literal per line.
 *
 * TWIN PARSER: `ARTIFACT_CDN_HOSTS` in `apps/ui/src/main/network-lockdown.ts`
 * — the Electron main process refuses every other host at the resolver and
 * the proxy, so a host added here and not there never loads in the app.
 * `network-lockdown.spec.ts` reads this array too.
 */
export const ARTIFACT_PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net/npm/ https://unpkg.com",
  "style-src 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net/npm/ https://unpkg.com",
  'img-src data:',
  'font-src data: https://fonts.gstatic.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net/npm/ https://unpkg.com',
  'media-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * The policy the daemon serves the framed page under: {@link ARTIFACT_PAGE_CSP}
 * with `'self'` added to `media-src`, for the audio and video the store copied in
 * ({@link withMediaRoute}) — a film cannot travel inside the page as a picture
 * does. In the sandbox the document's origin is opaque, but `'self'` is the origin
 * of its URL: measured in this app's Electron, where a `media-src data:` page was
 * refused the same file. Only a media element reaches that origin, and what it
 * fetches the page's script cannot read. Never in a share envelope or a saved file,
 * whose own origin is someone else's host or the disk.
 */
export const ARTIFACT_SERVED_PAGE_CSP = ARTIFACT_PAGE_CSP.replace(
  'media-src data:',
  "media-src data: 'self'",
);

/**
 * The headers every answer from the artifact route carries, the page and its
 * media alike:
 *  - `cross-origin-resource-policy: cross-origin` — the page is framed by the
 *    app's renderer and its media is played by a page in an opaque origin, both
 *    cross-origin to this route;
 *  - `x-content-type-options: nosniff` — a document or a film, never a sniffed
 *    type its bytes could pass for;
 *  - `referrer-policy: no-referrer` — the URL carries the per-artifact key, and
 *    every CDN request the page makes would otherwise hand it on;
 *  - `cache-control: no-store` — a version is immutable, but caching buys nothing
 *    and a stale wrapper after an app update is a real cost.
 */
export const ARTIFACT_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  'cross-origin-resource-policy': 'cross-origin',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

/** The relative form a stored page refers to one of its images by. */
const STORED_IMAGE_PREFIX = `${ARTIFACT_IMAGES_DIR}/`;

/**
 * A stored page with each picture it refers to written into it as a `data:`
 * URI, so the page needs nothing from the network to show them.
 *
 * `image` reads one picture by its file name and answers null for one the store
 * does not hold, which leaves that reference as written. Only a reference naming
 * one of this store's image files is touched; the rest of the page is written
 * back exactly as the agent wrote it.
 *
 * The pictures travel inside the page rather than from a route of their own on
 * purpose: `img-src` admits no origin, so a picture needs nothing the page's
 * script could reach the daemon with, and a saved or shared copy shows it too.
 * Audio and video are too large to carry and take the media route instead.
 */
export function withInlineImages(
  html: string,
  image: (
    file: string,
  ) => { mediaType: ArtifactImageMediaType; bytes: Buffer } | null,
): string {
  // Each file is asked for once per page, however many references name it. Every
  // reference still carries its own copy of the data URI in the served page.
  const inlined = new Map<string, string | null>();
  return mapStoredImageSources(html, (src) => {
    if (!src.startsWith(STORED_IMAGE_PREFIX)) {
      return src;
    }
    const file = src.slice(STORED_IMAGE_PREFIX.length);
    if (!ARTIFACT_IMAGE_FILE.test(file)) {
      return src;
    }
    let uri = inlined.get(file);
    if (uri === undefined) {
      const found = image(file);
      uri =
        found === null
          ? null
          : `data:${found.mediaType};base64,${found.bytes.toString('base64')}`;
      inlined.set(file, uri);
    }
    return uri ?? src;
  });
}

/** The relative form a stored page refers to one of its audio or video files by. */
const STORED_MEDIA_PREFIX = `${ARTIFACT_MEDIA_DIR}/`;

/**
 * A stored page with each audio and video file it plays pointed at the media
 * route, under the key the page itself was read with.
 *
 * The address is a path from the root rather than a whole URL, so it resolves
 * against whichever origin served the page — this daemon, or the LAN gateway in
 * front of it. Only the framed page is pointed there: a saved or shared copy has
 * no route to reach, and keeps the stored name.
 */
export function withMediaRoute(
  html: string,
  runId: string,
  artifactId: string,
  key: string,
): string {
  return mapStoredMediaSources(html, (src) => {
    if (!src.startsWith(STORED_MEDIA_PREFIX)) {
      return src;
    }
    const file = src.slice(STORED_MEDIA_PREFIX.length);
    if (!ARTIFACT_MEDIA_FILE.test(file)) {
      return src;
    }
    return `/v1/artifacts/${encodeURIComponent(runId)}/${encodeURIComponent(artifactId)}/${STORED_MEDIA_PREFIX}${file}?key=${encodeURIComponent(key)}`;
  });
}

/**
 * The message `source` tags on this channel.
 *
 * TWIN PARSER: apps/ui/src/renderer/chats/artifact-frame.tsx — the host half of
 * the same channel. The frame sends `links` (with a port, on which each clicked
 * link's address follows: {@link ARTIFACT_LINK_SCRIPT} and the host's
 * `use-frame-links.ts`), `ready`, `height`, `picture`, `escape`, `open-path`,
 * `answer`, `gesture` (`touch-start`, `touch-end`, `wheel-up`) and
 * `traversed`; the host sends `theme` and `answers`.
 * There is no generated type for a
 * `postMessage` payload, so these two files are the whole contract; a message or
 * field added to one must be added to the other.
 */
export const ARTIFACT_HOST_SOURCE = 'geniro-host';
export const ARTIFACT_FRAME_SOURCE = 'geniro-artifact';

/** Set on a page's root once the host's theme is applied; a page can set the theme's variables itself. TWIN: `DIAGNOSIS_SCRIPT` in `apps/ui/src/main/artifact-preview.ts`. */
export const ARTIFACT_THEMED_ATTRIBUTE = 'data-geniro-themed';

/**
 * The source of one of the page's own pictures, as the store inlines it
 * (`withInlineImages`). The wrapper matches a clicked `<img>` and a link target
 * against it, and the page runtime repoints a `href` or `data-*` to one.
 *
 * TWIN PARSER: `PICTURE_SOURCE` in apps/ui/src/renderer/chats/artifact-frame.tsx.
 */
export const ARTIFACT_PICTURE_SOURCE =
  '^data:image/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$';

/**
 * How long after an Escape's own task the wrapper watches the page for a
 * reaction before it hands the key to the host: none. The page's own handler
 * runs in that task, and what a framework redraws for it in a microtask after,
 * so either is seen; a change a timer or a transition makes later (a slide
 * still settling after the arrow pressed before) is no answer to the key.
 */
export const ARTIFACT_ESCAPE_SETTLE_MS = 0;

/** The shortest gap between two `wheel-up` gestures the frame relays. */
export const ARTIFACT_WHEEL_UP_GAP_MS = 100;

export const ARTIFACT_INLINE_HEIGHT = 520;

export const ARTIFACT_FRAME_FOLLOW_STEPS = 3;

export const ARTIFACT_FRAME_FOLLOW_WAIT_MS = 150;

export const ARTIFACT_FRAME_HOLDS = 3;

/**
 * How long a step the page takes through its own history (`history.back`,
 * `forward`, `go`) is waited for: a step that lands within it is the page's,
 * and is not relayed as `traversed`.
 */
export const ARTIFACT_OWN_TRAVERSAL_MS = 1000;

/**
 * The `history.state` field holding the mark the wrapper gives each entry the
 * page stands on: `key`, unique to one load of the page. A step onto an entry
 * with another key is a step back or forward; a hash step makes an entry with
 * no state, and one to the hash already shown keeps the entry and its mark.
 */
export const ARTIFACT_HISTORY_MARK = 'geniroArtifactStep';

const QUIRKS_CONTENT_HEIGHT = `(function () {
      var range = document.createRange();
      var bottom = 0;
      Array.prototype.forEach.call(body.childNodes, function (node) {
        if (node.nodeType === 1 && /^(absolute|fixed)$/.test(getComputedStyle(node).position)) return;
        range.selectNode(node);
        var box = range.getBoundingClientRect();
        if (box.height) bottom = Math.max(bottom, box.bottom);
      });
      if (!bottom) return 0;
      var style = getComputedStyle(body);
      return Math.ceil(bottom + window.scrollY + (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0) + (parseFloat(style.marginBottom) || 0));
    })()`;

/** How a published page measures itself: its content, and the frame only when it has none. */
const ROOT_HEIGHT = `Math.max(
      !body ? 0 : document.compatMode === 'BackCompat' ? ${QUIRKS_CONTENT_HEIGHT} : Math.max(body.scrollHeight, body.offsetHeight, Math.ceil(root.getBoundingClientRect().height)),
      root.scrollHeight > root.clientHeight ? root.scrollHeight : 0
    ) || root.scrollHeight`;

/**
 * How a plugin's page measures itself: its content alone, so a block that once
 * grew shrinks again.
 */
export const BODY_CONTENT_HEIGHT = `body ? Math.max(Math.ceil(body.getBoundingClientRect().height), body.scrollHeight) : 0`;

/**
 * geniro's own script inside the page — the only code here the agent did not
 * write, and it does eight things: it applies the theme, reports the height,
 * relays link and picture clicks and folder buttons, carries the page's answers
 * both ways, hands over an Escape the page ignored, relays the reader's scroll
 * gestures, and announces itself to the host once it runs.
 *
 * It RELAYS a touch starting and ending, and a wheel turned up, as `gesture`:
 * neither reaches the host's document from inside the frame, and the
 * transcript reads them to tell a reader scrolling it from the layout moving
 * it, so without them a swipe over the page while the chat follows its tail is
 * snapped back down.
 *
 * It RELAYS a click on an element carrying `data-geniro-open="<absolute path>"` as
 * `open-path`, which the host shows in Finder (a plain folder opens, anything else
 * is revealed). The host acts on it only while the user's click is fresh
 * (`navigator.userActivation`), so the page's script cannot open paths by itself.
 *
 * It CARRIES the page's answers (`geniro.saveAnswer`, `data-geniro-answer` controls):
 * each answer the runtime saves goes to the host as `answer` (one name, its value —
 * null when forgotten — and the page's save count), and the answers the host keeps
 * come back as `answers` — once the page is ready, after each of its saves lands
 * (naming the save counts it confirmed), and whenever another frame of it saves —
 * handed to the runtime as a window event. The runtime itself never talks to the host, since it also ships
 * in a saved file that has none.
 *
 * It APPLIES the theme: the host posts the resolved values of its own tokens
 * and this writes them onto `documentElement`, so a page that reached for
 * `var(--geniro-fg)` is painted in the user's actual theme and follows it when
 * they switch. The values have to arrive by message rather than be baked into
 * the response, because the daemon cannot read the renderer's stylesheets —
 * the token VALUES live in CSS files that only the renderer has parsed.
 *
 * And it REPORTS its height, so the frame can be sized to its content instead
 * of scrolling inside a box. `ResizeObserver` covers the case a load event
 * cannot: a page whose own script draws after first paint, which is most of
 * the interesting ones.
 *
 * Once the theme is written it fires `ARTIFACT_THEME_EVENT` on `window`, which
 * is how the page runtime (`artifact-runtime.ts`) knows to re-theme the charts
 * and diagrams it drew with the previous values.
 *
 * And it STOPS a link from navigating the frame; the link itself reaches the host
 * through {@link ARTIFACT_LINK_SCRIPT}. The
 * sandbox grants the page no popups, so this is the only way a link leaves the
 * frame. A link to one of the page's own pictures ({@link ARTIFACT_PICTURE_SOURCE})
 * is sent as `picture` instead, which the host opens in its image viewer: no
 * browser opens a `data:` address.
 *
 * A click on one of the page's own pictures is sent as `picture` too, and the
 * page's handlers for that click do not run: the wrapper listens on `window` in
 * the capture phase, ahead of the page's listeners on the document and on the
 * picture, so the page's own zoom never opens and an Escape closes the picture,
 * not the page.
 * A picture inside a link, a button, a label, a summary or an element carrying
 * `data-geniro-open` is left to that element, and so is a picture of any other
 * source (an svg, for one).
 *
 * And it HANDS the host an Escape the page did not act on. A key pressed while
 * focus is inside the frame never reaches the host's document, so without this
 * Escape could not close the full-screen view once the page was clicked. A page
 * that acts on Escape itself (closing its own lightbox) either cancels the event
 * or changes its DOM in the key's own task ({@link ARTIFACT_ESCAPE_SETTLE_MS});
 * either keeps the key in the page.
 *
 * It accepts a message only from its own parent (`event.source === parent`).
 * Nothing secret travels either way — colours and the page's own answers out, a
 * pixel height and the answers back — so this is about a stray message from
 * another frame confusing the page, not about secrecy.
 */
export function artifactWrapperScript({
  measure = ROOT_HEIGHT,
  pictures = true,
  followedHeight = null,
}: {
  measure?: string;
  pictures?: boolean;
  followedHeight?: number | null;
} = {}): string {
  return `
(function () {
  var root = document.documentElement;
  var last = -1;
  var sent = -1;
  var viewed = null;
  var wide = null;
  var follows = 0;
  var base = 0;
  var waiting = null;
  var holds = 0;
  var held = false;
  var picture = new RegExp(${JSON.stringify(ARTIFACT_PICTURE_SOURCE)});
  var controls = 'a[href], area[href], button, [role="button"], label, summary, [data-geniro-open]';
  function post(message) {
    message.source = ${JSON.stringify(ARTIFACT_FRAME_SOURCE)};
    parent.postMessage(message, '*');
  }
  // ---- the ground ----
  var host = null;
  function setVars(vars) {
    for (var name in vars) {
      try {
        root.style.setProperty(name, String(vars[name]));
      } catch (err) {
        /* a token the page cannot take is not worth failing the page over */
      }
    }
  }
  function rgbOf(value) {
    var match = /^rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+%?))?\\s*\\)$/.exec(String(value || '').trim());
    if (!match) return null;
    var alpha = match[4] === undefined ? 1 : match[4].slice(-1) === '%' ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
    return { r: +match[1], g: +match[2], b: +match[3], a: alpha };
  }
  // A colour as the browser resolves it — a hex, a name or a var() alike.
  function resolved(value) {
    if (!document.body) return null;
    var probe = document.createElement('span');
    probe.style.display = 'none';
    probe.style.color = value;
    document.body.appendChild(probe);
    var c = rgbOf(getComputedStyle(probe).color);
    probe.remove();
    return c;
  }
  function luminance(c) {
    function channel(v) {
      v = v / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  }
  function contrast(a, b) {
    var x = luminance(a);
    var y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function schemeOf(c) {
    return luminance(c) < 0.18 ? 'dark' : 'light';
  }
  // The ground the page paints itself, or null when it leaves it to the frame.
  function ownGround() {
    var nodes = [document.body, root];
    for (var i = 0; i < nodes.length; i++) {
      if (!nodes[i]) continue;
      var c = rgbOf(getComputedStyle(nodes[i]).backgroundColor);
      if (c && c.a >= 0.5) return c;
    }
    return null;
  }
  // The appearance the page's own colours ask for: the one its own ground is,
  // or — on the app's ground — the one its own text can be read on; null when
  // the app's theme suits it.
  function askedScheme() {
    if (!document.body) return null;
    var own = ownGround();
    if (own) return schemeOf(own);
    var text = rgbOf(getComputedStyle(document.body).color);
    var app = resolved(getComputedStyle(root).getPropertyValue('--geniro-bg').trim());
    if (!text || !app) return null;
    return contrast(text, app) < 3 ? (schemeOf(text) === 'dark' ? 'light' : 'dark') : null;
  }
  // The host's theme, unless the page's own colours ask for the other
  // appearance: then that appearance's palette, and a ground of it where the
  // page has none, so its text, links and code chips stay legible.
  function ground() {
    if (!host) return;
    setVars(host.vars);
    root.setAttribute(${JSON.stringify(ARTIFACT_THEMED_ATTRIBUTE)}, '');
    root.style.removeProperty('background-color');
    var scheme = host.scheme === 'dark' ? 'dark' : 'light';
    var asked = askedScheme();
    var palette = host.palettes && asked && asked !== scheme ? host.palettes[asked] : null;
    if (palette) {
      setVars(palette);
      if (!ownGround()) root.style.backgroundColor = palette['--geniro-bg'];
      scheme = asked;
    }
    root.style.colorScheme = scheme;
  }
  window.addEventListener('load', function () {
    ground();
    setTimeout(ground, 400);
    setTimeout(ground, 1500);
  });

  function send(height) {
    if (height === sent) return;
    sent = height;
    post({ type: 'height', height: height });
  }
  function measured() {
    var body = document.body;
    return ${measure};
  }
  function probe() {
    waiting = null;
    var height = measured();
    if (height !== last) follows = 0;
    last = height;
    send(height);
  }
  function hold() {
    held = true;
    holds += 1;
    send(Math.max(${followedHeight ?? 0}, base));
    setTimeout(report, 500);
  }
  function report() {
    var height = measured();
    var previous = last;
    var step = viewed === null ? 0 : window.innerHeight - viewed;
    var reshaped = wide !== null && window.innerWidth !== wide;
    last = height;
    viewed = window.innerHeight;
    wide = window.innerWidth;
    if (step === 0 && !reshaped && height === previous) return;
    if (held) {
      if (!reshaped && (step !== 0 || holds >= ${ARTIFACT_FRAME_HOLDS})) return;
      held = false;
      follows = 0;
    } else if (waiting !== null) {
      clearTimeout(waiting);
      waiting = null;
      follows = 0;
    } else if (step !== 0) {
      follows = step > 0 && height > viewed && height - previous >= step - 1 ? follows + 1 : 0;
      if (follows === 1) base = previous;
    }
    if (${followedHeight !== null} && follows === ${ARTIFACT_FRAME_FOLLOW_STEPS} && step !== 0) {
      waiting = setTimeout(probe, ${ARTIFACT_FRAME_FOLLOW_WAIT_MS});
      return;
    }
    if (${followedHeight !== null} && follows > ${ARTIFACT_FRAME_FOLLOW_STEPS}) {
      hold();
      return;
    }
    send(height);
  }
  window.addEventListener('message', function (event) {
    if (event.source !== parent) return;
    var data = event.data;
    if (!data || data.source !== ${JSON.stringify(ARTIFACT_HOST_SOURCE)}) return;
    if (data.type === 'theme' && data.vars) {
      host = data;
      ground();
      window.dispatchEvent(new Event(${JSON.stringify(ARTIFACT_THEME_EVENT)}));
      report();
    }
    if (data.type === 'answers' && data.values && typeof data.values === 'object') {
      window.dispatchEvent(
        new CustomEvent(${JSON.stringify(ARTIFACT_ANSWERS_EVENT)}, {
          detail: { values: data.values, confirmed: data.confirmed || null }
        })
      );
    }
  });
  window.addEventListener(${JSON.stringify(ARTIFACT_ANSWER_EVENT)}, function (event) {
    var saved = event.detail;
    if (saved && typeof saved.name === 'string') {
      post({
        type: 'answer',
        name: saved.name,
        value: saved.value === undefined ? null : saved.value,
        seq: saved.seq
      });
    }
  });
  window.addEventListener('load', report);
  window.addEventListener('resize', report);
  window.addEventListener('click', function (event) {
    var node = event.target;
    if (${pictures ? '' : 'true || '}!node || node.tagName !== 'IMG' || event.button !== 0) return;
    var src = node.currentSrc || node.getAttribute('src') || '';
    if (!picture.test(src) || node.closest(controls)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    post({ type: 'picture', src: src, alt: node.getAttribute('alt') || '' });
  }, true);
  // A link never navigates the frame, which has no history to come back to. A
  // same-page anchor keeps scrolling as it always did.
  document.addEventListener('click', function (event) {
    var node = event.target;
    var opener = node && node.closest ? node.closest('[data-geniro-open]') : null;
    var path = opener ? (opener.getAttribute('data-geniro-open') || '').trim() : '';
    if (path && event.button === 0) {
      event.preventDefault();
      post({ type: 'open-path', path: path });
      return;
    }
    var anchor = node && node.closest ? node.closest('a[href], area[href]') : null;
    if (!anchor || event.button !== 0) return;
    var href = (anchor.getAttribute('href') || '').trim();
    if (href.charAt(0) === '#') return;
    event.preventDefault();
    if (picture.test(href)) {
      var shown = anchor.querySelector('img');
      post({ type: 'picture', src: href, alt: shown ? shown.getAttribute('alt') || '' : '' });
    }
  }, true);
  window.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || typeof MutationObserver !== 'function') return;
    var changed = false;
    // A lightbox already closed still rewrites its class on Escape: an unchanged value is no reaction.
    var observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var record = records[i];
        if (
          record.type !== 'attributes' ||
          record.oldValue !== record.target.getAttribute(record.attributeName)
        ) {
          changed = true;
        }
      }
    });
    observer.observe(root, {
      attributes: true,
      attributeOldValue: true,
      childList: true,
      subtree: true
    });
    setTimeout(function () {
      observer.disconnect();
      if (!changed && !event.defaultPrevented) post({ type: 'escape' });
    }, ${ARTIFACT_ESCAPE_SETTLE_MS});
  }, true);
  function gesture(name) {
    post({ type: 'gesture', gesture: name });
  }
  // A hash or pushState step of the page joins the app's own history, so the
  // platform's Back steps the page before it reaches the app. Every entry the
  // page stands on gets a mark in its state, a key unique to this load. A
  // popstate onto another key is a step back or forward the page did not
  // take, which the host is told of. A page's own state keeps its fields beside
  // the mark (a state that is no plain object keeps no mark). A hash step lands
  // on an entry with no state, and one to the hash already shown keeps the
  // entry and its mark.
  var markName = ${JSON.stringify(ARTIFACT_HISTORY_MARK)};
  var historyKeys = 0;
  var loadKey = Math.random().toString(36).slice(2) + Date.now().toString(36);
  var ownTraversals = 0;
  var ownTraversalTimer = 0;
  var markEntry = history.replaceState.bind(history);
  function markOf(state) {
    var mark = state !== null && typeof state === 'object' ? state[markName] : null;
    return mark && typeof mark === 'object' && typeof mark.key === 'string' ? mark : null;
  }
  function keyOf(state) {
    if (state === null || state === undefined) return null;
    var mark = markOf(state);
    if (mark) return mark.key;
    try {
      return 'page:' + JSON.stringify(state);
    } catch (err) {
      return 'page:' + String(state);
    }
  }
  function withMark(state, mark) {
    var marked = {};
    if (state !== null && state !== undefined) {
      if (typeof state !== 'object' || Object.getPrototypeOf(state) !== Object.prototype) return state;
      for (var name in state) {
        if (Object.prototype.hasOwnProperty.call(state, name)) marked[name] = state[name];
      }
    }
    marked[markName] = mark;
    return marked;
  }
  function newKey() {
    return loadKey + ':' + ++historyKeys;
  }
  // The entry the page stands on now: its key, marking it when it has none.
  function keyThisEntry() {
    var state = history.state;
    if (state !== null && state !== undefined) return keyOf(state);
    var key = newKey();
    try {
      markEntry(withMark(null, { key: key }), '');
    } catch (err) {
      /* an entry that cannot be marked is told apart by this key alone */
    }
    return key;
  }
  var entryKey = keyThisEntry();
  ['back', 'forward', 'go'].forEach(function (name) {
    var step = history[name];
    if (typeof step !== 'function') return;
    history[name] = function () {
      ownTraversals += 1;
      clearTimeout(ownTraversalTimer);
      ownTraversalTimer = setTimeout(function () {
        ownTraversals = 0;
      }, ${ARTIFACT_OWN_TRAVERSAL_MS});
      return step.apply(history, arguments);
    };
  });
  ['pushState', 'replaceState'].forEach(function (name) {
    var write = history[name];
    if (typeof write !== 'function') return;
    history[name] = function (state) {
      var args = Array.prototype.slice.call(arguments);
      args[0] = withMark(state, { key: name === 'pushState' ? newKey() : entryKey });
      var result = write.apply(history, args);
      entryKey = keyOf(history.state) || newKey();
      return result;
    };
  });
  window.addEventListener('load', function () {
    entryKey = keyThisEntry();
  });
  window.addEventListener('hashchange', function () {
    entryKey = keyThisEntry();
  });
  window.addEventListener('popstate', function () {
    var landed = keyOf(history.state);
    var before = entryKey;
    entryKey = keyThisEntry();
    if (landed === null) return;
    if (ownTraversals > 0) {
      ownTraversals -= 1;
      return;
    }
    if (landed === before || document.readyState !== 'complete') return;
    post({ type: 'traversed' });
  });
  var gestureOptions = { passive: true, capture: true };
  window.addEventListener('touchstart', function () { gesture('touch-start'); }, gestureOptions);
  window.addEventListener('touchend', function () { gesture('touch-end'); }, gestureOptions);
  window.addEventListener('touchcancel', function () { gesture('touch-end'); }, gestureOptions);
  var wheelUpAt = 0;
  window.addEventListener('wheel', function (event) {
    var now = Date.now();
    if (event.deltaY >= 0 || now - wheelUpAt < ${ARTIFACT_WHEEL_UP_GAP_MS}) return;
    wheelUpAt = now;
    gesture('wheel-up');
  }, gestureOptions);
  if (typeof ResizeObserver === 'function') {
    var observe = function () {
      if (document.body) new ResizeObserver(report).observe(document.body);
      report();
    };
    if (document.body) observe();
    else window.addEventListener('DOMContentLoaded', observe);
  }
  post({ type: 'ready' });
})();
`.trim();
}

/** The wrapper of a published page. */
export const ARTIFACT_WRAPPER_SCRIPT = artifactWrapperScript({
  followedHeight: ARTIFACT_INLINE_HEIGHT,
});

/**
 * The one way a link leaves the frame: the address of a link the reader clicked,
 * on a port only this script holds.
 *
 * An address can carry the page's data out, and a message says nothing of who
 * sent it: the page's script shares the window with geniro's. So this runs
 * before any of it ({@link beforeEverything}), hands the host one end of a
 * channel and keeps the other in its closure. It sends once per click the
 * browser itself marks as the reader's (`isTrusted`), never for one a script
 * made. What it calls later is kept from the start, since a page may replace any
 * built-in, and strict mode keeps a replaced one from reaching this function
 * through `caller`.
 */
export const ARTIFACT_LINK_SCRIPT = `
(function () {
  'use strict';
  var channel = new MessageChannel();
  var port = channel.port1;
  var send = port.postMessage;
  var apply = Reflect.apply;
  parent.postMessage({ source: ${JSON.stringify(ARTIFACT_FRAME_SOURCE)}, type: 'links' }, '*', [channel.port2]);
  window.addEventListener('click', function (event) {
    var node = event.target;
    if (!event.isTrusted || event.button !== 0 || !node || !node.closest) return;
    var opener = node.closest('[data-geniro-open]');
    if (opener && opener.getAttribute('data-geniro-open').trim()) return;
    var anchor = node.closest('a[href], area[href]');
    if (anchor) apply(send, port, [String(anchor.getAttribute('href')).trim()]);
  }, true);
})();
`.trim();

const HTML5_DOCTYPE = /^\s*<!doctype html\s*>/i;
const ANY_DOCTYPE = /<!doctype/i;

/**
 * `block` ahead of everything in the document that could run, whatever the
 * document is made to look like. Only a plain doctype at the very start is
 * trusted to stand before it; any other start gets the block, under a doctype of
 * its own when the document has one, or the page would fall into quirks mode.
 */
function beforeEverything(html: string, block: string): string {
  const doctype = HTML5_DOCTYPE.exec(html)?.[0];
  if (doctype !== undefined) {
    return `${doctype}${block}${html.slice(doctype.length)}`;
  }
  return `${ANY_DOCTYPE.test(html) ? '<!doctype html>' : ''}${block}${html}`;
}

const BODY_FONT_SIZE = '14px';
const BODY_LINE_HEIGHT = '1.55';
const HEADING_LINE_HEIGHT = '1.3';
const HEADING_WEIGHT = '600';
const HEADING_SIZE = { h1: '1.6em', h2: '1.3em', h3: '1.1em', h4: '1em' };

/**
 * The base styling every artifact starts from — in the app's frame AND in the
 * file the user saves, so the two look the same.
 *
 * Every value is a `var(--geniro-*)` with a fallback, so the page is legible
 * before the host's theme message arrives and if it never does.
 *
 * The two RESET lines are floors against the two ways an agent's page routinely
 * overflows its frame: a width plus padding measured content-box, and an image
 * wider than the column. Both are what every modern stylesheet already
 * declares, so a page that sets them itself sets the same values; a page that
 * forgot them is the one this catches.
 *
 * The CENTRING lines are the third floor. An agent routinely caps its reading
 * column on `body` (`max-width: 880px`) while also writing `margin: 0`, which
 * pins the column to the left edge once the frame is wider than the cap — the
 * full-screen view, every time. A `margin-inline: auto` here would lose to that
 * `margin: 0`, so the centring lives on `html`, which pages leave alone: a flex
 * row that centres its one child. `flex: 1` keeps an uncapped body exactly as
 * wide as before, and `min-width: 0` keeps a wide table from stretching the body
 * past the frame, as block layout never did. A page that styles `html` or
 * `body` itself still wins.
 *
 * How a bare element looks is {@link ELEMENT_STYLE}'s, one layer lower. The
 * type, ground, palette, corners and code every page shares whatever its own
 * CSS says are the house style's ({@link houseStyleBlock}); the composition is
 * the agent's, and is asked for where the agent can act on it — the
 * `show_artifact` tool's own description.
 *
 * The GROUND is not here, because the two readings need different ones: see
 * {@link FRAME_GROUND}.
 */
const BASE_STYLE = `
*, *::before, *::after { box-sizing: border-box; }
img, svg, video, canvas { max-width: 100%; }
html { display: flex; justify-content: center; }
body {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 16px;
  color: ${themeVar('fg')};
  font-family: ${themeVar('font')};
  font-size: ${BODY_FONT_SIZE};
  line-height: ${BODY_LINE_HEIGHT};
  -webkit-font-smoothing: antialiased;
}
:root { color-scheme: light dark; }
a { color: ${themeVar('primary')}; }
`.trim();

/**
 * What a bare HTML element looks like before the page styles it — headings,
 * lists, tables, inline code, disclosures, form controls, focus — in the app's
 * tokens instead of the browser's defaults.
 *
 * MEASURED, not imagined: a survey of the agents' own pages found browser
 * defaults leaking through wherever a page's CSS stopped short — the native ▶
 * marker on 22 of 23 pages with a `<details>`, the system checkbox and select,
 * a table with no cell padding. Every page sets SOME of these and not others,
 * so a floor that answers each element on its own is what makes the rest
 * consistent.
 *
 * It sits in `geniro-elements`, the LOWEST layer ({@link ARTIFACT_LAYER_ORDER}):
 * below Tailwind's preflight, so a Tailwind page gets the reset its utilities
 * are written against (`ul` without bullets, `h1` at the body size), and below
 * every rule the page writes, so a page that styles an element keeps its own
 * look. It only fills what nothing else set.
 *
 * The GUARDS at the end are the exception, and are deliberately few:
 * `!important` in the lowest layer outranks every normal rule anywhere, so they
 * hold even against the page's own CSS. Each one undoes a rule the survey found
 * agents writing, and which has no right use on the element it guards:
 *  - `list-style-position: outside` on a `summary` hangs the marker into the
 *    box's padding, on top of its border (the screenshot that opened this);
 *  - `word-break: break-all` reaching a `code` breaks an id or a hash in the
 *    middle ("cw_case_switch_selecti | on") even where it fits its line.
 *    `overflow-wrap` is left to the page: forcing `break-word` stopped a
 *    table column shrinking below its longest token, which overflows a
 *    narrow frame.
 *
 * Controls get the app's chrome only when they carry no class: a page that
 * classed its own tabs or segmented buttons drew them, and a radius or a
 * ground leaking into them bent their underlines and corners.
 */
const ELEMENT_STYLE = `
:root { accent-color: ${themeVar('primary')}; }
h1, h2, h3, h4, h5, h6 { margin: 1.5em 0 0.5em; line-height: ${HEADING_LINE_HEIGHT}; font-weight: ${HEADING_WEIGHT}; text-wrap: pretty; }
h1 { font-size: ${HEADING_SIZE.h1}; margin-top: 0; }
h2 { font-size: ${HEADING_SIZE.h2}; }
h3 { font-size: ${HEADING_SIZE.h3}; }
h4, h5, h6 { font-size: ${HEADING_SIZE.h4}; }
ul, ol { padding-left: 1.5em; }
li::marker { color: ${themeVar('muted')}; }
hr { border: 0; border-top: 1px solid ${themeVar('border')}; margin: 1.5em 0; }
blockquote { margin: 0 0 1em; padding: 0.5em 1em; border-left: 3px solid ${themeVar('border')}; }
mark { background: color-mix(in srgb, ${themeVar('warning')} 30%, transparent); color: inherit; border-radius: 2px; }
kbd { padding: 0 0.4em; border: 1px solid ${themeVar('border')}; border-bottom-width: 2px; border-radius: 4px; font-size: 0.85em; }
dd { margin: 0 0 0.5em; }
figure { margin: 0 0 1em; }
figcaption { margin-top: 4px; font-size: 0.9em; color: ${themeVar('muted')}; }
img, video { height: auto; }
table { border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { padding: 6px 10px; text-align: left; vertical-align: top; border-top: 1px solid ${themeVar('border')}; }
table > :first-child > tr:first-child > *, table > tr:first-child > * { border-top: 0; }
th { font-weight: 600; }
summary { cursor: pointer; }
summary::marker { color: ${themeVar('muted')}; font-size: 0.8em; }
button, input, select, textarea { font: inherit; color: inherit; }
input:not([class], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="button"], [type="submit"], [type="reset"], [type="image"]), select:not([class]), textarea:not([class]) {
  padding: 5px 8px;
  background-color: ${themeVar('surface')};
  border: 1px solid ${themeVar('border')};
  border-radius: calc(${themeVar('radius')} - 2px);
}
button:not([class]), input:not([class]):is([type="button"], [type="submit"], [type="reset"]) {
  padding: 5px 12px;
  background-color: ${themeVar('surface')};
  border: 1px solid ${themeVar('border')};
  border-radius: calc(${themeVar('radius')} - 2px);
  cursor: pointer;
}
:disabled { opacity: 0.55; cursor: default; }
::placeholder { color: ${themeVar('muted')}; opacity: 1; }
:focus-visible { outline: 2px solid ${themeVar('primary')}; outline-offset: 2px; }
summary { list-style-position: inside !important; }
code { word-break: normal !important; }
`.trim();

/** {@link ELEMENT_STYLE} as the `<style>` that carries it. */
const ELEMENT_STYLE_BLOCK = `<style data-geniro="elements">@layer geniro-elements {\n${ELEMENT_STYLE}\n}</style>`;

/**
 * The framed page's ground: transparent rather than white, which is the one
 * line that makes an artifact look like part of the app instead of a document
 * pasted into it — the frame shows the app's own background through, so a page
 * that sets none inherits the user's theme. A page that sets its own still wins.
 *
 * It stays in `geniro-base`, where a page that sets its own ground still wins,
 * because only a `prototype` page keeps its own; every other page gets the same
 * transparent ground from the house style ({@link houseStyleBlock}), which no
 * page rule beats.
 *
 * The saved file must NOT carry it: a file has nothing behind it, so it would
 * land on the browser's white. Its ground is baked in by the renderer's export
 * (`artifact-export.ts`), with the theme the user was looking at; this block is
 * appended after that one in the same layer, so carrying this line there would
 * win and undo it.
 */
export const FRAME_GROUND = 'html, body { background: transparent; }';

/**
 * Where geniro's own block goes, if the document gave it a place to go.
 *
 * The LAST such tag, not the first — the negative lookahead is what makes it
 * last. An agent's page routinely emits markup from its own script, or
 * shows HTML as its subject, so an earlier `</body>` can sit INSIDE a script
 * or a string literal; splicing the block there ends that script element on
 * the block's own closing tag and breaks the page, taking the wrapper down
 * with it.
 */
const BODY_CLOSE = /<\/body\s*>(?![\s\S]*<\/body\s*>)/i;

/**
 * The base style as a `<style>` in the `geniro-base` layer
 * (ARTIFACT_LAYER_ORDER): above Tailwind's reset, below the kit and Tailwind's
 * utilities, so both outrank this floor and the page's own unlayered CSS
 * outranks all of it. The element floor ({@link ELEMENT_STYLE}) travels with
 * it; its layer, not its place in the document, is what ranks it.
 */
export function baseStyleBlock(ground: string | null): string {
  const css = ground === null ? BASE_STYLE : `${ground}\n${BASE_STYLE}`;
  return `${ELEMENT_STYLE_BLOCK}<style data-geniro="base">@layer geniro-base {\n${css}\n}</style>`;
}

const ICON_ELEMENTS =
  ':empty, [class*="material-symbols"], [class*="material-icons"], .fa, [class^="fa-"], [class*=" fa-"], .bi, [class^="bi-"], [class*=" bi-"]';
const MONO_ELEMENTS = 'code, kbd, samp, pre:not(.mermaid), .g-mono';

/**
 * The house style: the face, the ground, the body text, the heading scale, the
 * palette, the corner radius and the code look every page shares, whichever
 * agent wrote it and whatever its own CSS says.
 *
 * It lives in `geniro-house`, the FIRST layer ({@link ARTIFACT_LAYER_ORDER}),
 * and is written only in `!important` declarations. An important declaration
 * in the earliest layer outranks every other author declaration — unlayered or
 * in a later layer, important or not, a Tailwind utility and an inline
 * `style` attribute included; only an inline `!important` beats it. So a page
 * that imports a serif or paints its body cream still reads in the app's face
 * on the app's ground, and the description no longer has to be obeyed for the
 * pages to agree.
 *
 * Its palette half is a script ({@link ARTIFACT_PALETTE_SCRIPT}), since CSS
 * cannot select an element by the colour the page gave it. Code takes the
 * kit's look ({@link ARTIFACT_CODE_STYLE}) whatever highlight theme it loads.
 *
 * Icon fonts keep their own face, or their glyphs turn into letters: an empty
 * element has no text of its own, only the glyph its `::before` draws, and the
 * ligature and class-named fonts are listed. Layout, spacing and sizes stay the
 * page's: forcing them would flatten every component.
 *
 * A version of the component format sets `g-code` in the monospace too, and
 * leaves everything inside a `g-custom` block to that block's own styles: the
 * house rules skip its contents, and its palette skips the block's own
 * `<style>` and `style` attributes.
 */
function houseStyleBlock(ground: string, format: ArtifactFormat): string {
  const components = format === 'components';
  const mono = components ? `${MONO_ELEMENTS}, g-code` : MONO_ELEMENTS;
  const rules = `
html, body { background: ${ground} !important; color: ${themeVar('fg')} !important; }
body { font-size: ${BODY_FONT_SIZE} !important; line-height: ${BODY_LINE_HEIGHT} !important; }
:where(html, body, body *:not(${ICON_ELEMENTS})) { font-family: ${themeVar('font')} !important; }
:where(${mono}, :is(${mono}) *) { font-family: ${themeVar('font-mono')} !important; }
:where(h1, h2, h3, h4) { font-weight: ${HEADING_WEIGHT} !important; line-height: ${HEADING_LINE_HEIGHT} !important; letter-spacing: normal !important; text-transform: none !important; font-style: normal !important; }
:where(h1) { font-size: ${HEADING_SIZE.h1} !important; }
:where(h2) { font-size: ${HEADING_SIZE.h2} !important; }
:where(h3) { font-size: ${HEADING_SIZE.h3} !important; }
:where(h4) { font-size: ${HEADING_SIZE.h4} !important; }
${important(ARTIFACT_CODE_STYLE)}
`.trim();
  const css = components ? outsideCustom(rules) : rules;
  const palette = components
    ? ARTIFACT_COMPONENTS_PALETTE_SCRIPT
    : ARTIFACT_PALETTE_SCRIPT;
  return `<style data-geniro="house">@layer geniro-house {\n${css}\n}</style><style data-geniro="tables">@layer geniro-elements {\n${ARTIFACT_TABLE_STYLE}\n${ARTIFACT_BREAK_STYLE}\n}</style><script data-geniro="palette">${palette}</script>`;
}

/** Each `:where(…)` rule of `css` narrowed to elements outside a `g-custom` block. */
function outsideCustom(css: string): string {
  return css.replace(/^(:where\(.*?\)) \{/gm, '$1:where(:not(g-custom *)) {');
}

/** `css` with every declaration made `!important`. */
function important(css: string): string {
  return css.replace(
    /\{([^}]*)\}/g,
    (_, body: string) =>
      `{ ${body
        .split(';')
        .map((declaration) => declaration.trim())
        .filter(Boolean)
        .map((declaration) => `${declaration} !important;`)
        .join(' ')} }`,
  );
}

/** Geniro's styles for one reading of a page of this kind. */
function geniroStyle(
  kind: ArtifactKind | null,
  ground: string | null,
  houseGround: string,
  format: ArtifactFormat,
): string {
  const base = baseStyleBlock(ground);
  return takesHouseStyle(kind)
    ? `${base}${houseStyleBlock(houseGround, format)}`
    : base;
}

/** The components sheet a version of this format carries in its kit, or none. */
function componentsOf(format: ArtifactFormat): string | null {
  return format === 'components' ? ARTIFACT_COMPONENT_STYLE : null;
}

/** `block` spliced in just before the document's last `</body>`, or appended. */
function appendBlock(html: string, block: string): string {
  // A function replacer, so a `$&` or `$1` occurring in the agent's own styles
  // or script is not read as a replacement pattern.
  return BODY_CLOSE.test(html)
    ? html.replace(BODY_CLOSE, (close) => `${block}${close}`)
    : `${html}\n${block}`;
}

/**
 * One agent-authored document, wrapped for serving.
 *
 * The agent's markup is never sanitized or rewritten here — geniro only
 * splices its own blocks in beside it. (The store parses a page of the component
 * format once, at publish, only to warn the agent about markup outside the set,
 * `artifact-markup-check.ts`; what is served is still the text it wrote.) That is deliberate and it is what the
 * sandbox is for: trying to clean HTML is a losing game played for decades,
 * while an opaque origin under `ARTIFACT_PAGE_CSP` makes the question moot —
 * the page can load libraries from the fixed CDNs and open no channel of its
 * own, whatever it contains.
 *
 * geniro's block is appended at the END rather than injected into `<head>`, for
 * two reasons. A model's document is frequently a fragment with no `<head>` at
 * all, so there may be nothing to inject into; and the wrapper has to run after
 * the page's own script has defined whatever it draws, or the first height it
 * reports is of an empty body. The base style still lands first in the CASCADE
 * despite being last in the document, because it sits in a cascade layer below
 * everything the page, the kit or Tailwind writes.
 *
 * The page RUNTIME is the exception and goes in FRONT (`withArtifactRuntime`):
 * it defines helpers the page's own script calls, so it has to exist first. The
 * link script goes ahead of even that ({@link ARTIFACT_LINK_SCRIPT}).
 *
 * `kind` is the one the page was published under: a `prototype` (a mockup of
 * another product) keeps its own type and ground; every other page gets the
 * house style. `format` is the version's: a `legacy` one gets exactly the
 * blocks it always had, a `components` one the component sheet and runtime too.
 */
export function renderArtifactPage(
  html: string,
  kind: ArtifactKind | null = null,
  format: ArtifactFormat = 'legacy',
): string {
  return beforeEverything(
    appendBlock(
      withArtifactRuntime(html, kind, componentsOf(format)),
      `${geniroStyle(kind, FRAME_GROUND, 'transparent', format)}<script>${ARTIFACT_WRAPPER_SCRIPT}</script>`,
    ),
    `<script data-geniro="links">${ARTIFACT_LINK_SCRIPT}</script>`,
  );
}

/**
 * The agent's document for a saved file: with the page runtime its script
 * calls and the same base style the frame gives it — a saved page must look as
 * it did in the app — but without the frame wrapper, which is a handshake with
 * an embedder a file opened on its own will never have, and without the
 * frame's transparent ground ({@link FRAME_GROUND}). The house style's ground
 * is the theme's background instead, which the export and a share fill in.
 */
export function renderArtifactDocument(
  html: string,
  kind: ArtifactKind | null = null,
  format: ArtifactFormat = 'legacy',
): string {
  return appendBlock(
    withArtifactRuntime(html, kind, componentsOf(format)),
    geniroStyle(kind, null, themeVar('bg'), format),
  );
}
