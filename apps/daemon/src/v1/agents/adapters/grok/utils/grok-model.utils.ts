import type { AcpModelParameter } from '../../acp/acp-driver';
import {
  GROK_EFFORT_CONFIG_CATEGORY,
  GROK_EFFORT_CONFIG_ID,
} from '../grok.const';

/**
 * The model to select and the parameters to set after it. A stored model id the
 * session does not offer is dropped by the shared driver, so the turn runs on
 * the agent's own default.
 */
export function grokModelSelection(
  model: string | null | undefined,
  effort: string | null | undefined,
): { model: string | null; parameters: AcpModelParameter[] } {
  const wanted = effort?.trim();
  return {
    model: model?.trim() || null,
    parameters: wanted
      ? [
          {
            id: GROK_EFFORT_CONFIG_ID,
            value: wanted,
            category: GROK_EFFORT_CONFIG_CATEGORY,
          },
        ]
      : [],
  };
}
