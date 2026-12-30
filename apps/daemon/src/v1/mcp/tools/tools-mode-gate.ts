import { CODE_MODE_DIRECT_TOOLS } from '../../agents/chat.types';
import type { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { McpTool } from '../mcp.types';

const DIRECT_TOOLS: ReadonlySet<string> = new Set<string>(
  CODE_MODE_DIRECT_TOOLS,
);

/**
 * Lists a classic tool only while the user has the classic tools on; in code
 * mode `execute` reaches it instead. A tool whose names are all in
 * `CODE_MODE_DIRECT_TOOLS` stays listed beside `execute` on both modes, so a
 * team member calls its single action directly. A call by name still goes
 * through, so a CLI that listed the tools before the switch was flipped is not
 * refused.
 */
export function gatedForToolsMode(
  tool: McpTool,
  mode: Pick<GeniroToolsModeService, 'modeOf'>,
): McpTool {
  const direct = tool.names().every((name) => DIRECT_TOOLS.has(name));
  return {
    names: () => tool.names(),
    handles: (name) => tool.handles(name),
    list: (context) =>
      mode.modeOf(context.runId) === 'classic' || direct
        ? tool.list(context)
        : [],
    call: (name, args, context) => tool.call(name, args, context),
  };
}
