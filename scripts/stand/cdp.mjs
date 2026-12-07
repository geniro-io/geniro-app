#!/usr/bin/env node
import { writeFileSync } from 'node:fs';

import {
  cdpSession,
  clickTargetProbe,
  isRendererTarget,
  pageTargets,
} from './lib.mjs';

const USAGE = `usage: node scripts/stand/cdp.mjs <cdp port> [tab <n>] [width|phone <px>[x<px>]] [cpu <rate>] <command> [then <command> …]
  eval '<js>'            print the value of an expression (promises awaited)
  shot <file.png>        save the viewport
  click '<css>'          click the first visible, uncovered match with a real pointer
  text-click '<text>'    click what reads exactly <text> (its text, own text or aria-label), controls first: dialogs, then main, then the page
  reload                 reload ignoring the cache
  align                  list the centred rows on screen whose items' centres differ by more than 1px
  raw <Method> ['<json>'] any other CDP method
  width <w>[x<h>]        emulate a viewport <w> wide (and <h> tall) for the rest of this call, then wait for the layout to settle (0 clears); alone it prints the size
  phone <w>x<h>          the same as width, as a phone: a mobile viewport with touch input, so (pointer: coarse) matches
  cpu <rate>             slow the renderer's CPU <rate> times for the rest of this call (after width, before the command)
  then                   run the next command in the same session, so width, phone and cpu hold across all of them
  type '<text>' [ms]     type <text> into the focused field one key at a time, <ms> apart (default 100); calls window.__standTypeStart() before and prints window.__standTypeEnd() after, when the page defines them
  compose '<text>' [ms]  type <text> as a phone keyboard does: each word grows as an IME composition one letter at a time and is committed at the space; the same hooks as type
  resize <w>x<h>         change the emulated viewport mid-chain, as an on-screen keyboard opening or closing does
  wait <ms>              pause, keeping the session
  preload '<js>'         reload with <js> run before the page's own scripts (for this load only)
  tab                    list the page targets with their index
  tab <n> <command>      run <command> on the n-th page target (default: the renderer)`;

const ALIGN_PROBE = `(() => {
  const shown = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const findings = [];
  let rows = 0;
  for (const row of document.querySelectorAll('body *')) {
    if (!shown(row)) continue;
    const style = getComputedStyle(row);
    if (!style.display.includes('flex') || style.flexDirection.startsWith('column') || style.alignItems !== 'center') continue;
    const box = row.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) continue;
    const items = [...row.children].filter((item) => {
      if (!shown(item)) return false;
      const own = getComputedStyle(item);
      if (own.position === 'absolute' || own.position === 'fixed') return false;
      if (own.alignSelf !== 'auto' && own.alignSelf !== 'center') return false;
      const rect = item.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    if (items.length < 2) continue;
    const rects = items.map((item) => item.getBoundingClientRect());
    const tops = rects.map((rect) => rect.top);
    if (Math.max(...tops) - Math.min(...tops) > box.height) continue;
    rows += 1;
    const centres = rects.map((rect) => rect.top + rect.height / 2);
    const spread = Math.max(...centres) - Math.min(...centres);
    if (spread > 1) {
      findings.push({
        spread: Math.round(spread * 10) / 10,
        row: (row.getAttribute('data-slot') ?? row.tagName.toLowerCase()) + ' ' + String(row.className).slice(0, 80),
        text: (row.textContent ?? '').trim().slice(0, 60),
        items: items.map((item, at) => item.tagName.toLowerCase() + '@' + centres[at].toFixed(1)),
      });
    }
  }
  return { rows, findings };
})()`;

const TYPE_GAP_MS = 100;
const TYPE_TAIL_MS = 1000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const [, , portArg, ...argv] = process.argv;
if (!portArg || !/^\d+$/.test(portArg) || argv.length === 0) {
  console.error(USAGE);
  process.exit(2);
}

async function pointerClick(call, box) {
  await call('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: box.x,
    y: box.y,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: box.x,
    y: box.y,
    button: 'left',
    clickCount: 1,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: box.x,
    y: box.y,
    button: 'left',
    clickCount: 1,
  });
}

async function tap(call, box) {
  const point = [{ x: box.x, y: box.y }];
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const SETTLE_MS = 1200;

const SETTLE = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, ${SETTLE_MS}))))`;

const cssFinder = (selector) =>
  `() => [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.checkVisibility())`;

const textFinder = (text) => `() => {
  const wanted = ${JSON.stringify(text)}.trim();
  const clickable = 'button, a, [role="button"], [role="option"], [role="menuitem"], [role="tab"], label, summary';
  const reads = (e) =>
    (e.innerText ?? '').trim() === wanted ||
    e.getAttribute('aria-label') === wanted ||
    [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim() === wanted;
  const scopes = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]'), ...document.querySelectorAll('main'), document.body];
  const found = [];
  for (const scope of scopes) {
    if (!scope.checkVisibility()) continue;
    const hits = [...scope.querySelectorAll('*')].filter((e) => e.checkVisibility() && reads(e));
    const deepest = hits.filter((e) => !hits.some((other) => other !== e && e.contains(other)));
    for (const e of deepest) {
      const target = e.closest(clickable) ?? e;
      if (!found.includes(target)) found.push(target);
    }
  }
  return [...found.filter((e) => e.matches(clickable)), ...found.filter((e) => !e.matches(clickable))];
}`;

async function run(session, command, args) {
  const { call, evaluate } = session;
  switch (command) {
    case 'eval':
      return JSON.stringify(await evaluate(args[0] ?? 'undefined'), null, 2);
    case 'shot': {
      if (!args[0]) throw new Error('shot needs a file path');
      const result = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(args[0], Buffer.from(result.data, 'base64'));
      return `saved ${args[0]}`;
    }
    case 'click':
    case 'text-click': {
      if (!args[0]) throw new Error(`${command} needs an argument`);
      const box = await evaluate(
        clickTargetProbe(
          command === 'click' ? cssFinder(args[0]) : textFinder(args[0]),
        ),
      );
      if (!box)
        throw new Error(
          command === 'click'
            ? `no visible element matches ${args[0]}`
            : `no visible element reads exactly "${args[0]}"`,
        );
      if (box.covered)
        throw new Error(
          `every match is covered at its centre by ${box.covered}; close what is on top first`,
        );
      if (session.mobile) await tap(call, box);
      else await pointerClick(call, box);
      return `clicked ${box.tag} at ${Math.round(box.x)},${Math.round(box.y)}`;
    }
    case 'reload':
      await call('Page.reload', { ignoreCache: true });
      return 'reloaded';
    case 'type': {
      if (args[0] === undefined) throw new Error('type needs the text to type');
      const gap = Number(args[1] ?? TYPE_GAP_MS);
      await evaluate('window.__standTypeStart?.()');
      for (const key of args[0]) {
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key, unmodifiedText: key });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key });
        await sleep(gap);
      }
      await sleep(TYPE_TAIL_MS);
      return JSON.stringify((await evaluate('window.__standTypeEnd?.() ?? null')) ?? null, null, 2);
    }
    case 'compose': {
      if (args[0] === undefined) throw new Error('compose needs the text to type');
      const gap = Number(args[1] ?? TYPE_GAP_MS);
      await evaluate('window.__standTypeStart?.()');
      for (const [index, word] of args[0].split(' ').entries()) {
        if (index > 0) {
          await call('Input.insertText', { text: ' ' });
          await sleep(gap);
        }
        for (let end = 1; end <= word.length; end += 1) {
          await call('Input.imeSetComposition', {
            text: word.slice(0, end),
            selectionStart: end,
            selectionEnd: end,
          });
          await sleep(gap);
        }
        if (word !== '') await call('Input.insertText', { text: word });
      }
      await sleep(TYPE_TAIL_MS);
      return JSON.stringify((await evaluate('window.__standTypeEnd?.() ?? null')) ?? null, null, 2);
    }
    case 'resize': {
      const [px, tall] = String(args[0]).split('x').map(Number);
      if (!Number.isInteger(px) || !Number.isInteger(tall) || px <= 0 || tall <= 0)
        throw new Error('resize needs <w>x<h> in whole pixels');
      await call('Emulation.setDeviceMetricsOverride', { width: px, height: tall, deviceScaleFactor: 0, mobile: session.mobile === true });
      await evaluate(SETTLE);
      return `viewport ${await evaluate('window.innerWidth + "x" + window.innerHeight')}`;
    }
    case 'wait':
      await sleep(Number(args[0] ?? 0));
      return `waited ${Number(args[0] ?? 0)} ms`;
    case 'preload': {
      if (!args[0]) throw new Error('preload needs the script to run');
      await call('Page.enable');
      await call('Page.addScriptToEvaluateOnNewDocument', { source: args[0] });
      await call('Page.reload', { ignoreCache: true });
      await sleep(SETTLE_MS);
      await evaluate("new Promise((done) => document.readyState === 'complete' ? done() : addEventListener('load', () => done(), { once: true }))");
      await evaluate(SETTLE);
      return 'reloaded with the preload';
    }
    case 'align':
      return JSON.stringify(await evaluate(ALIGN_PROBE), null, 2);
    case 'raw': {
      if (!args[0]) throw new Error('raw needs a CDP method');
      return JSON.stringify(
        (await call(args[0], JSON.parse(args[1] ?? '{}'))) ?? null,
      );
    }
    default:
      throw new Error(`unknown command "${command}"\n${USAGE}`);
  }
}

async function main() {
  const steps = [...argv];
  const targets = await pageTargets(portArg);
  let target = targets.find(isRendererTarget);
  if (steps[0] === 'tab') {
    steps.shift();
    if (steps.length === 0) {
      targets.forEach((t, index) =>
        console.log(`${index}\t${t.url}\t${t.title}`),
      );
      return;
    }
    const index = Number(steps.shift());
    if (!Number.isInteger(index) || !targets[index])
      throw new Error(`no page target ${index}; run "tab" to list them`);
    target = targets[index];
  }
  if (!target)
    throw new Error('no renderer target; run "tab" to list the page targets');

  const session = await cdpSession(target);
  const { call, evaluate } = session;
  try {
    if (steps[0] === 'width' || steps[0] === 'phone') {
      const mobile = steps.shift() === 'phone';
      const [px, tall] = String(steps.shift()).split('x').map(Number);
      if (
        !Number.isInteger(px) ||
        px < 0 ||
        (tall !== undefined && (!Number.isInteger(tall) || tall <= 0))
      )
        throw new Error('width needs whole pixels: <w> or <w>x<h>');
      if (px === 0) {
        await call('Emulation.clearDeviceMetricsOverride');
      } else {
        const height = tall ?? (await evaluate('window.innerHeight'));
        await call('Emulation.setDeviceMetricsOverride', {
          width: px,
          height,
          deviceScaleFactor: 0,
          mobile,
        });
        if (mobile) {
          session.mobile = true;
          await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        }
      }
      await evaluate(SETTLE);
      if (steps.length === 0) {
        console.log(
          `viewport ${await evaluate('window.innerWidth + "x" + window.innerHeight')}`,
        );
        return;
      }
    }
    if (steps[0] === 'cpu') {
      steps.shift();
      const rate = Number(steps.shift());
      if (!(rate >= 1)) throw new Error('cpu needs a rate of 1 or more');
      await call('Emulation.setCPUThrottlingRate', { rate });
    }
    const commands = [[]];
    for (const step of steps) {
      if (step === 'then') commands.push([]);
      else commands[commands.length - 1].push(step);
    }
    if (commands.length > 1 && commands[0].length === 0) commands.shift();
    for (const [command, ...args] of commands) {
      if (command === undefined) throw new Error('then needs a command after it');
      console.log(await run(session, command, args));
    }
  } finally {
    session.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
