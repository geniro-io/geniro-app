import type { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { McpTool } from '../mcp.types';

/**
 * Lists a classic tool only while the user has the classic tools on; in code
 * mode `execute` reaches it instead. A call by name still goes through, so a
 * CLI that listed the tools before the switch was flipped is not refused.
 */
export function gatedForToolsMode(
  tool: McpTool,
  mode: Pick<GeniroToolsModeService, 'mode'>,
): McpTool {
  return {
    names: () => tool.names(),
    handles: (name) => tool.handles(name),
    list: (context) => (mode.mode === 'classic' ? tool.list(context) : []),
    call: (name, args, context) => tool.call(name, args, context),
  };
}
