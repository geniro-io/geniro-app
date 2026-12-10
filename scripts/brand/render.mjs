#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import electron from 'electron';

import { electronBinary } from '../check-native.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATES = join(REPO, 'docs/brand/linkedin');
const OUT = join(TEMPLATES, 'out');
const SCALE = 2;
const SLIDE = { width: 1080, height: 1350 };

/**
 * Every file one render writes, from slides.json: a PNG per slide, the
 * carousel as one PDF, and each social cover.
 */
export function renderPlan(spec, out = OUT) {
  const slides = spec.carousel.map((slide, index) => ({
    index,
    file: join(
      out,
      'slides',
      `${String(index + 1).padStart(2, '0')}-${slide.shot ?? slide.kind}.png`,
    ),
  }));
  const covers = spec.covers.map((cover) => ({
    cover,
    file: join(out, `${cover.name}.png`),
  }));
  return { slides, pdf: join(out, 'geniro-carousel.pdf'), covers };
}

async function render() {
  const { app, BrowserWindow } = electron;
  app.dock?.hide();
  await app.whenReady();
  const spec = JSON.parse(readFileSync(join(TEMPLATES, 'slides.json'), 'utf8'));
  const plan = renderPlan(spec);
  const page = new BrowserWindow({
    show: false,
    width: SLIDE.width,
    height: SLIDE.height,
    paintWhenInitiallyHidden: true,
  });
  const cdp = page.webContents.debugger;
  cdp.attach('1.3');
  const call = (method, params = {}) => cdp.sendCommand(method, params);
  const draw = async (input, width, height) => {
    // Emulating before the first load crashes Electron's main process (44.5).
    await page.loadURL(pathToFileURL(join(TEMPLATES, 'slide.html')).href);
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: SCALE,
      mobile: false,
    });
    const { result, exceptionDetails } = await call('Runtime.evaluate', {
      expression: `draw(${JSON.stringify(input)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails)
      throw new Error(
        exceptionDetails.exception?.description ?? exceptionDetails.text,
      );
    return result.value;
  };
  const capture = async ({ zooms, ...box }, file) => {
    const { data } = await call('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { ...box, scale: 1 },
    });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(
      `${file}  zoom ${zooms.map((zoom) => zoom.toFixed(2)).join(', ') || '-'}`,
    );
  };

  const boxes = await draw(
    { slides: spec.carousel, shotScale: spec.shotScale },
    SLIDE.width,
    SLIDE.height,
  );
  for (const { index, file } of plan.slides) await capture(boxes[index], file);
  await call('Emulation.clearDeviceMetricsOverride');
  writeFileSync(
    plan.pdf,
    await page.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { marginType: 'none' },
    }),
  );
  console.log(plan.pdf);

  for (const { cover, file } of plan.covers) {
    const [box] = await draw(
      { cover, shotScale: spec.shotScale },
      cover.width,
      cover.height,
    );
    await capture(box, file);
  }
  app.quit();
}

if (process.versions.electron && process.type === 'browser') {
  render().catch((error) => {
    console.error(error.stack ?? error.message);
    process.exit(1);
  });
} else if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { status } = spawnSync(
    electronBinary(REPO),
    [fileURLToPath(import.meta.url)],
    {
      stdio: 'inherit',
      env: Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => key !== 'ELECTRON_RUN_AS_NODE',
        ),
      ),
    },
  );
  process.exit(status ?? 1);
}
