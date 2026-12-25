import { z } from 'zod';

import {
  applyArgSynonyms,
  type ArgSynonyms,
} from '../../../../utils/tool-arg-synonyms';
import type { BrowserOp } from '../../../browser/browser.types';
import type { ToolArgs } from '../../mcp.types';
import {
  browserCookiesField,
  browserTabColorField,
  browserTabNameField,
  browserUrlField,
  readBrowserOp,
} from '../browser-shared/browser-args';

export const BrowserOpenArgsSchema = z.object({
  url: browserUrlField.describe(
    'The page to open, as an http(s) address — a preview stand, a staging site, a docs page. localhost addresses work.',
  ),
  ownCookies: z
    .object({
      label: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .describe(
          'A short name for this tab’s identity, shown on the tab — e.g. "admin" or "customer".',
        ),
      cookies: browserCookiesField,
    })
    .strict()
    .optional()
    .describe(
      'Open the tab with ITS OWN in-memory cookies instead of this chat’s: they are set before the first load and vanish with the tab, so two tabs can be signed in as two users at once.',
    ),
  name: browserTabNameField.optional(),
  color: browserTabColorField.optional(),
});

export const BROWSER_OPEN_SYNONYMS: ArgSynonyms = { label: 'name' };

/** `browser_open`'s arguments as the operation main runs. */
export function readBrowserOpen(
  args: Record<string, unknown>,
): ToolArgs<BrowserOp> {
  // Beside `ownCookies` a stray label may mean either name, so it is asked about.
  const sent = (value: unknown) => value !== undefined && value !== null;
  if (sent(args.label) && sent(args.ownCookies)) {
    return {
      ok: false,
      error:
        'label goes inside ownCookies — send ownCookies: {label, cookies}, and `name` for the name shown on the tab',
    };
  }
  const renamed = applyArgSynonyms(args, BROWSER_OPEN_SYNONYMS, {
    showValues: true,
  });
  if (!renamed.ok) {
    return renamed;
  }
  return readBrowserOp(
    BrowserOpenArgsSchema,
    renamed.args,
    ({ url, ownCookies, name, color }) => ({
      kind: 'open',
      url,
      ...(ownCookies === undefined ? {} : { ownCookies }),
      ...(name === undefined ? {} : { name }),
      ...(color === undefined ? {} : { color }),
    }),
  );
}
