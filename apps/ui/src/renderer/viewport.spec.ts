import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const INDEX_HTML = readFileSync(join(__dirname, 'index.html'), 'utf8');
const GLOBAL_CSS = readFileSync(join(__dirname, 'styles/global.css'), 'utf8');

/**
 * The page a phone opens over the LAN gateway. Electron ignores the viewport
 * tag, so none of this is reachable from the desktop and jsdom lays nothing
 * out — the declarations themselves are what can regress.
 */
describe('the phone viewport', () => {
  it('leaves pinch-zoom alone', () => {
    // Android Chrome and Samsung Internet honour a scale cap, so a paired
    // Android phone could not zoom at all while it was set.
    const viewport = /<meta\s+name="viewport"\s+content="([^"]*)"/.exec(
      INDEX_HTML,
    )?.[1];
    expect(viewport).toContain('width=device-width, initial-scale=1.0');
    expect(viewport).not.toMatch(/maximum-scale|user-scalable/);
  });

  it('leaves the keyboard key to the script, which never gives it to iOS', () => {
    expect(INDEX_HTML).not.toContain('interactive-widget');
  });

  it('draws the markdown editor at 16px on a phone, where iOS would zoom into it', () => {
    // With the cap gone, the one field whose size the vendor pins with
    // !important needs its own rule — the field primitives carry
    // `max-sm:text-[16px]`. A literal 16px: `--text-base` is 1rem, and this
    // app's rem is 15px, so the first version of this rule still zoomed.
    const rule =
      /@media \(width < 40rem\)\s*\{\s*\.md-editor-surface \.w-md-editor-text,\s*\.md-editor-surface \.w-md-editor-text-pre > code\s*\{([^}]*)\}/.exec(
        GLOBAL_CSS,
      );
    expect(rule?.[1]).toContain('font-size: 16px !important');
  });

  it('hands a swipe on a flow under flow-touch-scroll back to the browser', () => {
    const rule = /\.flow-touch-scroll \.react-flow__pane\s*\{([^}]*)\}/.exec(
      GLOBAL_CSS,
    );
    expect(rule?.[1]).toContain('touch-action: manipulation');
  });

  it('lets the page frame an artifact served from its own origin', () => {
    // On a phone `daemonBaseUrl` is the gateway's (or the tunnel's) origin, so
    // an artifact frame is same-origin; with loopback alone the browser
    // refused it and the card stayed white.
    const csp =
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(
        INDEX_HTML,
      )?.[1];
    const frameSrc = csp
      ?.split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .find(([name]) => name === 'frame-src');
    expect(frameSrc).toContain("'self'");
    expect(frameSrc).toContain('http://127.0.0.1:*');
  });

  it('keeps every absolutely positioned element inside the clipped body', () => {
    // An element positioned against the root instead escaped `overflow: clip`
    // and gave the document height past the screen; iPad Safari then left the
    // keyboard's lift in place, the title bar off the top and an empty band
    // along the bottom.
    const body = /\n {2}body \{([^}]*)\}/.exec(GLOBAL_CSS)?.[1];
    expect(body).toMatch(/\bposition: relative;/);
  });

  it("docks a form's actions row at the bottom of its surface's body while the keyboard is up", () => {
    const row =
      /:root\[data-keyboard-actions-docked\]\s+\[data-visible-viewport\]\s+\[data-keyboard-actions\]\s*\{([^}]*)\}/.exec(
        GLOBAL_CSS,
      )?.[1];
    expect(row).toMatch(/\bposition: sticky;/);
    expect(row).toMatch(
      /\bbottom: min\(\s*0px,\s*calc\(var\(--keyboard-actions-skirt\) - var\(--keyboard-actions-pad, 0px\)\)\s*\);/,
    );
    expect(row).toMatch(
      /--keyboard-actions-paint: var\(\s*--keyboard-actions-ground,\s*var\(--color-background\)\s*\);/,
    );
    expect(row).toMatch(/\bbackground-color: var\(--keyboard-actions-paint\);/);
    expect(row).toMatch(
      /0 var\(--keyboard-actions-skirt\) 0 var\(--keyboard-actions-paint\)/,
    );
    expect(row).toMatch(
      /--keyboard-actions-skirt: max\(14px, var\(--floating-status-room, 0px\)\);/,
    );
    expect(row).not.toMatch(/\bpadding/);
    expect(row).toMatch(
      /0 calc\(-1 \* var\(--keyboard-actions-lift\)\) 0 var\(--keyboard-actions-paint\)/,
    );
  });

  it('keeps the caret typed in a surface above its docked actions row', () => {
    const body =
      /:root\[data-keyboard-actions-docked\]\s+\[data-visible-viewport\]\s+:has\(\[data-keyboard-actions\]\)\s*\{([^}]*)\}/.exec(
        GLOBAL_CSS,
      )?.[1];
    expect(body).toMatch(
      /\bscroll-padding-bottom: calc\(\s*var\(--keyboard-actions-room, 0px\) \+\s*max\(0px, var\(--floating-status-room, 0px\) - 14px\)\s*\);/,
    );
  });
});
