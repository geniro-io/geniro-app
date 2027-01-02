import { HOST_BROWSER_SET_WIDTH_TOOL } from '../../../agents/chat.types';
import type { BrowserOp } from '../../../browser/browser.types';
import type { ToolArgs } from '../../mcp.types';
import { BrowserTool } from '../browser-shared/browser-tool';
import { browserSetWidthInstructions } from './browser-set-width.instructions';
import { readBrowserSetWidth } from './browser-set-width.reader';
import { browserSetWidthSchema } from './browser-set-width.schema';

/** `browser_set_width` */
export class BrowserSetWidthTool extends BrowserTool {
  readonly name = HOST_BROWSER_SET_WIDTH_TOOL;

  protected instructions(): string {
    return browserSetWidthInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return browserSetWidthSchema();
  }

  protected readOp(args: Record<string, unknown>): ToolArgs<BrowserOp> {
    return readBrowserSetWidth(args);
  }
}
