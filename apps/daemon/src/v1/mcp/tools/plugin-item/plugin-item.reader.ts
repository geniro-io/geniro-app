import {
  type HostPluginItemAnswer,
  type HostPluginItemInput,
  PluginItemSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** A `plugin_item` call's arguments, or why they cannot be read. */
export function readPluginItemArgs(
  args: Record<string, unknown>,
): ToolArgs<HostPluginItemInput> {
  const read = readToolArgs(PluginItemSchema.strict(), args);
  return read.ok &&
    read.query.action === undefined &&
    read.query.number !== undefined
    ? { ok: false, error: 'action: say what to do with the item' }
    : read;
}

/** A call's answer, one JSON document first. */
export function pluginItemResultText(answer: HostPluginItemAnswer): string {
  const json = JSON.stringify(answer);
  switch (answer.status) {
    case 'refused':
      return `${json}\nNothing was pressed.`;
    case 'card_shown':
      return `${json}\nThe user sees the item and decides on the card. Do not start anything yourself.`;
    default:
      return json;
  }
}
