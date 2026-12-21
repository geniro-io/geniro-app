#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LaunchRefused,
  REFUSED_EXIT_CODE,
  parseLaunchId,
  proofTarget,
  verifyLaunch,
} from '../stand/launch.mjs';
import {
  cdpSession,
  clickTargetProbe,
  cssFinder,
  pause,
  pointerClick,
  tap,
  textFinder,
} from '../stand/lib.mjs';
import { ALWAYS_MOCKED, SHOTS } from './shots.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const USAGE = `usage: node scripts/brand/shoot.mjs <launch id> [name …]
  Re-shoots docs/screenshots and docs/brand/linkedin/shots from a stand
  booted with --seed readme, checked as cdp.mjs checks it before every shot.
  Names pick some shots; --list prints them all.`;

const WAIT_MS = 10_000;

/** What every shot waits out before it is taken: placeholders still loading. */
const SETTLED = [{ waitGone: 'Loading models' }];
const SETTLE_MS = 900;

/** The shots to take, in list order: every one, or those named. */
export function pickShots(shots, names) {
  if (names.length === 0) return shots;
  const unknown = names.filter(
    (name) => !shots.some((shot) => shot.name === name),
  );
  if (unknown.length > 0)
    throw new Error(`no shot named ${unknown.join(', ')}`);
  return shots.filter((shot) => names.includes(shot.name));
}

/**
 * A box grown by its padding, held inside the viewport and cut to at most
 * `limit` from its top left corner, in whole pixels.
 */
export function clipBox(box, pad, view, limit = {}) {
  const [top, right, bottom, left] = Array.isArray(pad)
    ? pad
    : [pad, pad, pad, pad];
  const x = Math.max(0, Math.floor(box.x - left));
  const y = Math.max(0, Math.floor(box.y - top));
  const x2 = Math.min(view.width, Math.ceil(box.x + box.width + right));
  const y2 = Math.min(view.height, Math.ceil(box.y + box.height + bottom));
  return {
    x,
    y,
    width: Math.min(x2 - x, limit.width ?? Infinity),
    height: Math.min(y2 - y, limit.height ?? Infinity),
  };
}

/** A clip selector and the visible match it names: `css@n` is the n-th, plain `css` the smallest. */
export function parseClipSelector(selector) {
  const match = /^(.*)@(\d+)$/.exec(selector);
  return match
    ? { css: match[1], nth: Number(match[2]) }
    : { css: selector, nth: null };
}

/** The smallest box holding every one of the boxes. */
export function unionBox(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

const settle = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, ${SETTLE_MS}))))`;

async function waitUntil(evaluate, expression, what) {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return;
    await pause(150);
  }
  throw new Error(`gave up waiting for ${what}`);
}

const visible = (selector) =>
  `[...document.querySelectorAll(${JSON.stringify(selector)})].some((e) => e.checkVisibility())`;

const showsText = (text) =>
  `document.body.textContent.toLowerCase().includes(${JSON.stringify(text.toLowerCase())})`;

const boxOf = (selector) => {
  const { css, nth } = parseClipSelector(selector);
  return `(() => {
  const area = (e) => e.getBoundingClientRect().width * e.getBoundingClientRect().height;
  const shown = [...document.querySelectorAll(${JSON.stringify(css)})].filter((e) => e.checkVisibility() && area(e) > 0);
  const el = ${nth === null ? 'shown.sort((a, b) => area(a) - area(b))[0]' : `shown[${nth}]`};
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
})()`;
};

const topOf = (text) => `(() => {
  const el = [...document.querySelectorAll('main *, [role="dialog"] *')].find(
    (e) => e.checkVisibility() && e.childElementCount === 0 && (e.textContent ?? '').trim().startsWith(${JSON.stringify(text)}),
  );
  return el ? el.getBoundingClientRect().top : null;
})()`;

/**
 * Wheel the page until the text sits `top` pixels down: a chat holds its
 * transcript to the bottom until a person scrolls it, and only a real wheel
 * counts as one.
 */
async function wheelTo(session, text, top, view) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const at = await session.evaluate(topOf(text));
    if (at === null) throw new Error(`nothing reads "${text}" to scroll to`);
    if (Math.abs(at - top) < 4) return;
    await session.call('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: Math.round(view.width * 0.6),
      y: Math.round(view.height / 2),
      deltaX: 0,
      deltaY: at - top,
    });
    await session.evaluate(settle);
  }
}

async function click(session, finder, label) {
  const box = await session.evaluate(clickTargetProbe(finder));
  if (!box || box.covered)
    throw new Error(
      `cannot click ${label}${box?.covered ? `: covered by ${box.covered}` : ''}`,
    );
  if (session.mobile) await tap(session.call, box);
  else await pointerClick(session.call, box);
  await session.evaluate(settle);
}

async function step(session, action) {
  const { evaluate } = session;
  if (action.go !== undefined) {
    await evaluate(`location.hash = ${JSON.stringify(action.go)}`);
    await evaluate(settle);
  } else if (action.click)
    await click(session, cssFinder(action.click), action.click);
  else if (action.text)
    await click(session, textFinder(action.text), `"${action.text}"`);
  else if (action.waitFor)
    await waitUntil(evaluate, visible(action.waitFor), action.waitFor);
  else if (action.waitText)
    await waitUntil(
      evaluate,
      showsText(action.waitText),
      `"${action.waitText}"`,
    );
  else if (action.waitGone)
    await waitUntil(
      evaluate,
      `!(${showsText(action.waitGone)})`,
      `"${action.waitGone}" to go`,
    );
  else if (action.scrollTo)
    await wheelTo(session, action.scrollTo, action.top ?? 110, session.view);
  else if (action.eval) {
    await evaluate(action.eval);
    await evaluate(settle);
  } else if (action.key) {
    await session.call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: action.key,
      code: action.key,
      windowsVirtualKeyCode: action.key === 'Escape' ? 27 : 0,
    });
    await session.call('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: action.key,
      code: action.key,
    });
    await evaluate(settle);
  } else if (action.hover) {
    const [x, y] = action.hover;
    await session.call('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
    });
    await evaluate(settle);
  } else if (action.run) {
    await action.run(session);
    await evaluate(settle);
  } else if (action.pause) await pause(action.pause);
  else throw new Error(`unknown step ${JSON.stringify(action)}`);
}

/**
 * Replace the body of every response a mock matches, keeping its status and
 * headers, so a mocked route still answers the renderer's CORS check.
 */
async function rewriteResponses(session, mocks) {
  const stop = session.on('Fetch.requestPaused', async (event) => {
    const { requestId, request } = event;
    const mock = mocks.find((m) => new RegExp(m.url).test(request.url));
    try {
      if (
        !mock ||
        request.method === 'OPTIONS' ||
        event.responseStatusCode !== 200
      ) {
        await session.call('Fetch.continueRequest', { requestId });
        return;
      }
      const { body, base64Encoded } = await session.call(
        'Fetch.getResponseBody',
        { requestId },
      );
      const real = JSON.parse(
        base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body,
      );
      await session.call('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: event.responseHeaders.filter(
          (header) => header.name.toLowerCase() !== 'content-length',
        ),
        body: Buffer.from(JSON.stringify(mock.body(real, new Date()))).toString(
          'base64',
        ),
      });
    } catch {
      await session
        .call('Fetch.continueRequest', { requestId })
        .catch(() => {});
    }
  });
  await session.call('Fetch.enable', {
    patterns: mocks.map((m) => ({
      urlPattern: m.pattern,
      requestStage: 'Response',
    })),
  });
  return async () => {
    stop();
    await session.call('Fetch.disable');
  };
}

async function shoot(session, shot) {
  const view = {
    width: 1440,
    height: 920,
    scale: 2,
    mobile: false,
    ...shot.view,
  };
  session.mobile = view.mobile;
  session.view = view;
  await session.call('Emulation.setDeviceMetricsOverride', {
    width: view.width,
    height: view.height,
    deviceScaleFactor: view.scale,
    mobile: view.mobile,
  });
  await session.call('Emulation.setTouchEmulationEnabled', {
    enabled: view.mobile,
    maxTouchPoints: view.mobile ? 5 : 1,
  });
  const unmock = await rewriteResponses(session, [
    ...ALWAYS_MOCKED,
    ...(shot.mocks ?? []),
  ]);
  try {
    await session.evaluate('location.hash = "#/"');
    await session.call('Page.reload', { ignoreCache: true });
    await pause(SETTLE_MS);
    await waitUntil(
      session.evaluate,
      visible('[data-slot="titlebar"], [data-slot="nav-rail"], nav'),
      'the app',
    );
    for (const action of [...shot.steps, ...SETTLED])
      await step(session, action);
    let clip;
    if (shot.clip) {
      const boxes = [];
      for (const selector of [shot.clip.selector].flat()) {
        const box = await session.evaluate(boxOf(selector));
        if (!box)
          throw new Error(`nothing visible matches ${selector} to crop`);
        boxes.push(box);
      }
      clip = {
        ...clipBox(unionBox(boxes), shot.clip.pad ?? 0, view, shot.clip.limit),
        scale: 1,
      };
    }
    const { data } = await session.call('Page.captureScreenshot', {
      format: 'png',
      ...(clip ? { clip } : {}),
    });
    const file = join(REPO, shot.out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  } finally {
    for (const action of shot.after ?? [])
      await step(session, action).catch(() => {});
    await unmock();
  }
}

async function main() {
  const [launchArg, ...rest] = process.argv.slice(2);
  if (rest.includes('--list') || launchArg === '--list') {
    for (const shot of SHOTS) console.log(`${shot.name}\t${shot.out}`);
    return;
  }
  if (!launchArg) {
    console.error(USAGE);
    process.exit(2);
  }
  const launchId = parseLaunchId(launchArg);
  const shots = pickShots(SHOTS, rest);
  const { record, targets } = await verifyLaunch(launchId);
  const target = proofTarget(record, targets);
  const session = await cdpSession(target);
  const verify = () => verifyLaunch(launchId, { session, targetId: target.id });
  let failed = 0;
  try {
    await verify();
    await session.call('Page.enable');
    for (const shot of shots) {
      await verify();
      try {
        console.log(`${shot.name}\t${await shoot(session, shot)}`);
      } catch (error) {
        failed += 1;
        console.error(`${shot.name}\tFAILED: ${error.message}`);
      }
    }
  } finally {
    await session.call('Emulation.clearDeviceMetricsOverride').catch(() => {});
    session.close();
  }
  if (failed > 0) process.exit(1);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(error instanceof LaunchRefused ? REFUSED_EXIT_CODE : 1);
  });
}
