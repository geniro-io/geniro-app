import { PHONE_PAGE_WIDTH } from '../../shared/contracts';
import type { BrowserTab } from './browser-service';
import { attachDebugger } from './tab-debugger';

/** The window a page believes it is in while its width is held. */
export interface PageViewport {
  width: number;
  height: number;
  /** How large the page is drawn: the view's width over `width`. */
  scale: number;
  /** A phone's: the page is told it is one, and a press is a tap. */
  phone: boolean;
}

interface Emulated {
  asked: string;
  phone: boolean;
  last: Promise<void>;
}

const emulated = new WeakMap<BrowserTab, Emulated>();

export const pageViewportOf = (
  pageWidth: number,
  view: { width: number; height: number },
): PageViewport => {
  const scale = view.width / pageWidth;
  return {
    width: pageWidth,
    height: Math.max(1, Math.round(view.height / scale)),
    scale,
    phone: pageWidth === PHONE_PAGE_WIDTH,
  };
};

/** The command that gives the page its held size, or its view's own when none is held. */
export function pageMetricsCommand(viewport: PageViewport | null): {
  method: string;
  params?: Record<string, unknown>;
} {
  return viewport === null
    ? { method: 'Emulation.clearDeviceMetricsOverride' }
    : {
        method: 'Emulation.setDeviceMetricsOverride',
        params: {
          width: viewport.width,
          height: viewport.height,
          deviceScaleFactor: 0,
          mobile: viewport.phone,
          scale: viewport.scale,
        },
      };
}

/**
 * Brings the page to `viewport`, once per change and in the order asked.
 * Rejects when the tab's debugger refuses; the next call then tries again.
 */
export function holdPageViewport(
  tab: BrowserTab,
  viewport: PageViewport | null,
): Promise<void> {
  const before = emulated.get(tab);
  const asked = viewport === null ? '' : JSON.stringify(viewport);
  if ((before?.asked ?? '') === asked) {
    return before?.last ?? Promise.resolve();
  }
  const phone = viewport?.phone === true;
  const touchChanges = phone !== (before?.phone ?? false);
  const apply = async (): Promise<void> => {
    attachDebugger(tab);
    const { debugger: page } = tab.view.webContents;
    const { method, params } = pageMetricsCommand(viewport);
    await page.sendCommand(method, params);
    if (touchChanges) {
      await page.sendCommand('Emulation.setTouchEmulationEnabled', {
        enabled: phone,
        maxTouchPoints: phone ? 5 : 1,
      });
      // While the user picks an element main keeps their presses from the page, which it cannot do with a tap.
      await tapWithMouse(tab, phone && tab.picker === null);
    }
  };
  const mine: Emulated = {
    asked,
    phone,
    last: (before?.last ?? Promise.resolve())
      .catch(() => undefined)
      .then(apply)
      .catch((error: unknown) => {
        if (emulated.get(tab) === mine) {
          emulated.delete(tab);
        }
        throw error;
      }),
  };
  emulated.set(tab, mine);
  return mine.last;
}

/**
 * Runs a screenshot in its turn among the changes of the page's size: Chromium
 * gives the page back the size it had as the picture was begun, and a change
 * made meanwhile would be lost.
 */
export function pictureInTurn<T>(
  tab: BrowserTab,
  take: () => Promise<T>,
): Promise<T> {
  const held = emulated.get(tab);
  const taken = (held?.last ?? Promise.resolve())
    .catch(() => undefined)
    .then(take);
  if (held !== undefined) {
    held.last = taken.then(
      () => undefined,
      () => undefined,
    );
  }
  return taken;
}

/**
 * Has a page on a window draw. One that draws no frames, as in a window nobody
 * sees, is not told its new size before it draws one, and stays laid out at the old.
 */
export async function drawFrame(tab: BrowserTab): Promise<void> {
  await pictureInTurn(tab, () =>
    tab.view.webContents.debugger.sendCommand('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 1,
    }),
  ).catch(() => undefined);
}

/** Whether the user's mouse taps the page as a finger does. */
export async function tapWithMouse(
  tab: BrowserTab,
  enabled: boolean,
): Promise<void> {
  await tab.view.webContents.debugger.sendCommand(
    'Emulation.setEmitTouchEventsForMouse',
    { enabled, configuration: enabled ? 'mobile' : 'desktop' },
  );
}
