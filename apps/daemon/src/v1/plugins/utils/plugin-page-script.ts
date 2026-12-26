import {
  ARTIFACT_FRAME_SOURCE,
  ARTIFACT_HOST_SOURCE,
} from '../../agents/utils/artifact-page';
import {
  ARTIFACT_THEME_FALLBACK_JSON,
  ARTIFACT_THEME_READER_SCRIPT,
} from '../../agents/utils/artifact-runtime';

/**
 * Geniro's own script of a plugin's page, ahead of every script of the author's:
 * `geniro.onData`, `geniro.theme`, and, on a page that may act, the one way a
 * click on a link or on `[data-press]` reaches the app.
 *
 * Both go over a port only this closure holds, once per click the browser itself
 * marks as the user's, so the author's code can neither open an address nor
 * press a button by itself. A press names the data the page was last handed
 * (`at`), set right before the page's callbacks draw it, so the app can refuse a
 * click on rows it has already replaced. What the script calls later is kept from
 * the start, since a page may replace any built-in.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/plugin-page-frame.tsx` reads `links`
 * with its port, and a press off that port
 * (`{type: 'press', button, item, inputs, at}`); it sends `data`
 * (`{data, at, error, stale, presses}`).
 */
export function pluginPageScript(acts: boolean): string {
  return `
(function () {
  'use strict';
  var root = document.documentElement;
  var FALLBACK = ${ARTIFACT_THEME_FALLBACK_JSON};
${ARTIFACT_THEME_READER_SCRIPT}
  var apply = Reflect.apply;
  var listeners = [];
  var latest = null;
  var shownAt = null;

  function tell(listener, reading) {
    try {
      listener(reading);
    } catch (err) {
      setTimeout(function () { throw err; }, 0);
    }
  }

  Object.defineProperty(window, 'geniro', {
    enumerable: true,
    value: Object.freeze({
      theme: theme,
      token: token,
      onData: function (listener) {
        if (typeof listener !== 'function') throw new TypeError('geniro.onData takes a function');
        listeners.push(listener);
        if (latest) tell(listener, latest);
      }
    })
  });

  window.addEventListener('message', function (event) {
    var message = event.data;
    if (!event.isTrusted || event.source !== parent || !message) return;
    if (message.source !== ${JSON.stringify(ARTIFACT_HOST_SOURCE)} || message.type !== 'data') return;
    latest = {
      data: message.data,
      at: message.at,
      error: message.error,
      stale: message.stale,
      presses: message.presses
    };
    shownAt = message.at;
    listeners.slice().forEach(function (listener) { tell(listener, latest); });
  }, true);
${acts ? CLICKS : ''}})();
`.trim();
}

const CLICKS = `
  var channel = new MessageChannel();
  var port = channel.port1;
  var send = port.postMessage;
  var closest = Element.prototype.closest;
  var read = Element.prototype.getAttribute;
  var byId = document.getElementById;
  parent.postMessage({ source: ${JSON.stringify(ARTIFACT_FRAME_SOURCE)}, type: 'links' }, '*', [channel.port2]);

  function typedIn(names) {
    var inputs = {};
    String(names || '').split(/\\s+/).forEach(function (name) {
      var field = name ? apply(byId, document, [name]) : null;
      if (field && typeof field.value === 'string') inputs[name] = field.value;
    });
    return inputs;
  }

  window.addEventListener('click', function (event) {
    var node = event.target;
    if (!event.isTrusted || event.button !== 0 || !(node instanceof Element)) return;
    var button = apply(closest, node, ['[data-press]']);
    if (button) {
      var item = apply(read, button, ['data-item']);
      apply(send, port, [{
        type: 'press',
        button: String(apply(read, button, ['data-press'])),
        item: item !== null && /^\\d{1,9}$/.test(item) ? Number(item) : null,
        inputs: typedIn(apply(read, button, ['data-input'])),
        at: shownAt
      }]);
      return;
    }
    var anchor = apply(closest, node, ['a[href], area[href]']);
    if (anchor) apply(send, port, [String(apply(read, anchor, ['href'])).trim()]);
  }, true);
`;
