import { z } from 'zod';

import type { BrowserOp } from '../../../browser/browser.types';
import type { ToolArgs } from '../../mcp.types';
import { browserTabField, readBrowserOp } from '../browser-shared/browser-args';

export const BrowserSetWidthArgsSchema = z.object({
  tab: browserTabField,
  width: z
    .enum(['phone', 'desktop', 'pane'])
    .describe(
      'phone: 390 px with touch; desktop: 1280 px; pane: follow the browser pane.',
    ),
});

/** `browser_set_width`'s arguments as the operation main runs. */
export function readBrowserSetWidth(
  args: Record<string, unknown>,
): ToolArgs<BrowserOp> {
  return readBrowserOp(BrowserSetWidthArgsSchema, args, ({ tab, width }) => ({
    kind: 'width',
    tab,
    width,
  }));
}
