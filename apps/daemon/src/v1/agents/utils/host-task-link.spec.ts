import { describe, expect, it } from 'vitest';

import {
  HOST_ATTACH_TASK_TOOL,
  HOST_DETACH_TASK_TOOL,
  HOST_MILESTONE_TOOL,
} from '../chat.types';
import { isHostTaskLinkCall } from './host-task-link';

const SERVER = 'geniro';

describe('isHostTaskLinkCall', () => {
  it("matches claude's and cursor's spellings of both link tools", () => {
    for (const tool of [HOST_ATTACH_TASK_TOOL, HOST_DETACH_TASK_TOOL]) {
      expect(isHostTaskLinkCall(SERVER, `mcp__${SERVER}__${tool}`)).toBe(true);
      expect(isHostTaskLinkCall(SERVER, `${SERVER}-${tool}: ${tool}`)).toBe(
        true,
      );
    }
  });

  it('refuses another geniro tool, a bare name, another server and no server', () => {
    expect(
      isHostTaskLinkCall(SERVER, `mcp__${SERVER}__${HOST_MILESTONE_TOOL}`),
    ).toBe(false);
    expect(isHostTaskLinkCall(SERVER, HOST_ATTACH_TASK_TOOL)).toBe(false);
    expect(
      isHostTaskLinkCall(SERVER, `mcp__acme__${HOST_ATTACH_TASK_TOOL}`),
    ).toBe(false);
    expect(
      isHostTaskLinkCall(null, `mcp__${SERVER}__${HOST_DETACH_TASK_TOOL}`),
    ).toBe(false);
  });
});
