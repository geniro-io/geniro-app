import { z } from 'zod';

import {
  BROWSER_WAIT_DEFAULT_MS,
  BROWSER_WAIT_MAX_MS,
  type BrowserOp,
} from '../../../browser/browser.types';
import type { ToolArgs } from '../../mcp.types';
import { browserTabField, readBrowserOp } from '../browser-shared/browser-args';

const phrase = z.string().trim().min(1).max(500);

export const BrowserWaitForArgsSchema = z.object({
  tab: browserTabField,
  text: phrase
    .optional()
    .describe(
      'Wait until this text is visible on the page (any letter case, line breaks and repeated spaces ignored).',
    ),
  gone: phrase
    .optional()
    .describe('Wait until this text is no longer visible on the page.'),
  expression: z
    .string()
    .trim()
    .min(1)
    .max(20000)
    .optional()
    .describe(
      'Wait until this JavaScript expression, evaluated in the page, is truthy. A promise it returns is awaited.',
    ),
  timeout_ms: z
    .number()
    .int()
    .min(100)
    .max(BROWSER_WAIT_MAX_MS)
    .optional()
    .describe(
      `How long to wait, in milliseconds: ${BROWSER_WAIT_DEFAULT_MS} by default, at most ${BROWSER_WAIT_MAX_MS}.`,
    ),
});

/** `browser_wait_for`'s arguments as the operation main runs. */
export function readBrowserWaitFor(
  args: Record<string, unknown>,
): ToolArgs<BrowserOp> {
  const read = readBrowserOp(
    BrowserWaitForArgsSchema,
    args,
    ({ tab, text, gone, expression, timeout_ms: timeoutMs }) => ({
      kind: 'waitFor',
      tab,
      ...(text === undefined ? {} : { text }),
      ...(gone === undefined ? {} : { gone }),
      ...(expression === undefined ? {} : { expression }),
      timeoutMs: timeoutMs ?? BROWSER_WAIT_DEFAULT_MS,
    }),
  );
  if (
    read.ok &&
    read.query.kind === 'waitFor' &&
    read.query.text === undefined &&
    read.query.gone === undefined &&
    read.query.expression === undefined
  ) {
    return {
      ok: false,
      error: 'give `text`, `gone` or `expression`: what to wait for',
    };
  }
  return read;
}
