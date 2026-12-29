// Usage: node shoot.cjs <browser ws url> <page url> <width> <selector> <outDir> [dark|light]
// Screenshots every element matching the selector on a page, through CDP, by its page rectangle.
const fs = require('fs');
const [, , wsUrl, pageUrl, widthArg, selector, outDir, theme] = process.argv;
const ws = new WebSocket(wsUrl);
let seq = 0;
const waiting = new Map();
const events = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error.message));
    else w.resolve(m.result);
  } else if (m.method) events.push(m);
};
const send = (method, params, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(
      JSON.stringify(
        Object.assign(
          { id, method, params: params || {} },
          sessionId ? { sessionId } : {},
        ),
      ),
    );
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
ws.onerror = (e) => {
  console.error('ws error', e.message || e);
  process.exit(1);
};
ws.onopen = async () => {
  try {
    const { targetId } = await send('Target.createTarget', {
      url: 'about:blank',
    });
    const { sessionId } = await send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const S = (m, p) => send(m, p, sessionId);
    await S('Page.enable');
    await S('Runtime.enable');
    await S('Emulation.setDeviceMetricsOverride', {
      width: Number(widthArg),
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const errs = [];
    await S('Page.navigate', { url: pageUrl });
    for (
      let i = 0;
      i < 80 && !events.some((e) => e.method === 'Page.loadEventFired');
      i++
    )
      await sleep(100);
    await sleep(1500);
    const ev = async (expr) => {
      const r = await S('Runtime.evaluate', {
        expression: expr,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.exceptionDetails)
        throw new Error(
          r.exceptionDetails.text +
            ' ' +
            JSON.stringify(r.exceptionDetails.exception || {}),
        );
      return r.result.value;
    };
    if (theme) {
      await ev(
        '(() => { const b = document.querySelector(\'[data-setth="' +
          theme +
          '"]\'); if (b) b.click(); })()',
      );
      await sleep(500);
    }
    for (const e of events) {
      if (e.method === 'Runtime.exceptionThrown')
        errs.push(String((e.params.exceptionDetails || {}).text).slice(0, 120));
      if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
        errs.push(String(((e.params.args || [])[0] || {}).value).slice(0, 120));
    }
    const info = await ev(
      '(() => { const f = [...document.querySelectorAll(' +
        JSON.stringify(selector) +
        ')]; return {rects: f.map((e) => { const r = e.getBoundingClientRect(); return [Math.floor(r.left + scrollX), Math.floor(r.top + scrollY), Math.ceil(r.width), Math.ceil(r.height)]; }), left: document.querySelectorAll("i[data-lucide]").length, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, imgs: [...document.images].filter((i) => !i.naturalWidth).length, nimg: document.images.length, answers: document.querySelectorAll("[data-geniro-answer]").length, th: (document.querySelector(".mk") || {dataset: {}}).dataset.th}; })()',
    );
    /* ALIGN_CHECK */
    let align = null;
    if (outDir === 'align') {
      align = await ev(
        '(() => { const out = []; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5; }; for (const el of document.querySelectorAll(".mk *")) { const cs = getComputedStyle(el); if (cs.display !== "flex" && cs.display !== "inline-flex") continue; if (cs.flexDirection.indexOf("column") === 0 || cs.alignItems !== "center") continue; const kids = [...el.children].filter((k) => { if (!vis(k)) return false; const c = getComputedStyle(k); return c.position !== "absolute" && c.position !== "fixed" && (c.alignSelf === "auto" || c.alignSelf === "center" || c.alignSelf === "normal"); }); if (kids.length < 2) continue; const box = el.getBoundingClientRect(); const rows = kids.map((k) => k.getBoundingClientRect()); const oneLine = rows.every((r) => r.height <= box.height + 0.5) && (cs.flexWrap === "nowrap" || rows.every((r) => Math.abs((r.top + r.bottom) / 2 - (box.top + box.bottom) / 2) < box.height / 2)); if (cs.flexWrap !== "nowrap" && box.height > 2.2 * Math.max.apply(null, rows.map((r) => r.height))) continue; const cen = rows.map((r) => (r.top + r.bottom) / 2); const lo = Math.min.apply(null, cen), hi = Math.max.apply(null, cen); if (hi - lo > 1.05) out.push({row: String(el.className).slice(0, 40), dev: Math.round((hi - lo) * 10) / 10, kids: kids.map((k, i) => String(k.className || k.tagName).slice(0, 22) + "@" + (Math.round((cen[i] - lo) * 10) / 10)).slice(0, 7).join(" | "), text: el.textContent.trim().replace(/\\s+/g, " ").slice(0, 46)}); } const seen = {}; return out.filter((o) => { const k = o.row + o.kids; if (seen[k]) { seen[k]++; return false; } seen[k] = 1; return true; }).slice(0, 60); })()',
      );
    }
    if (outDir && outDir !== '-' && outDir !== 'align') {
      fs.mkdirSync(outDir, { recursive: true });
      let i = 0;
      for (const [x, y, width, height] of info.rects) {
        if (width < 2 || height < 2) {
          i++;
          continue;
        }
        const shot = await S('Page.captureScreenshot', {
          format: 'png',
          clip: { x, y, width, height, scale: 1 },
          captureBeyondViewport: true,
        });
        fs.writeFileSync(
          outDir + '/s-' + String(i++).padStart(2, '0') + '.png',
          Buffer.from(shot.data, 'base64'),
        );
      }
    }
    await send('Target.closeTarget', { targetId });
    console.log(
      JSON.stringify({
        n: info.rects.length,
        left: info.left,
        sw: info.sw,
        cw: info.cw,
        brokenImgs: info.imgs,
        imgs: info.nimg,
        answers: info.answers,
        th: info.th,
        heights: info.rects.map((r) => r[3]),
        errs,
        align,
      }),
    );
    process.exit(0);
  } catch (e) {
    console.error(String((e && e.stack) || e));
    process.exit(1);
  }
};
