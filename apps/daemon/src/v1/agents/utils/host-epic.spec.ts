import { describe, expect, it } from 'vitest';

import {
  HOST_PLAN_EPIC_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
} from '../chat.types';
import { isHostEpicCall } from './host-epic';

const SERVER = 'geniro';

describe('isHostEpicCall', () => {
  it('lets the epic tools of this run’s own server through unasked, and no other server’s', () => {
    for (const tool of [HOST_PLAN_EPIC_TOOL, HOST_REPORT_EPIC_CHECK_TOOL]) {
      expect(isHostEpicCall(SERVER, `mcp__${SERVER}__${tool}`)).toBe(true);
      expect(isHostEpicCall(SERVER, `mcp__acme__${tool}`)).toBe(false);
      expect(isHostEpicCall(null, `mcp__${SERVER}__${tool}`)).toBe(false);
    }
  });
});
