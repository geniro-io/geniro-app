import { describe, expect, it } from 'vitest';

import {
  HOST_LIST_SCHEDULES_TOOL,
  HOST_PROPOSE_SCHEDULE_TOOL,
} from '../chat.types';
import { isHostScheduleCall } from './host-schedules';

const SERVER = 'geniro-1a2b3c4d';

describe('isHostScheduleCall', () => {
  it('approves both schedule tools in claude and cursor spellings', () => {
    for (const tool of [HOST_LIST_SCHEDULES_TOOL, HOST_PROPOSE_SCHEDULE_TOOL]) {
      expect(isHostScheduleCall(SERVER, `mcp__${SERVER}__${tool}`)).toBe(true);
      expect(isHostScheduleCall(SERVER, `${SERVER}-${tool}: ${tool}`)).toBe(
        true,
      );
    }
  });

  it('refuses another tool and a same-named tool on another server', () => {
    expect(isHostScheduleCall(SERVER, `mcp__${SERVER}__delete_task`)).toBe(
      false,
    );
    expect(isHostScheduleCall(SERVER, 'mcp__acme__propose_schedule')).toBe(
      false,
    );
    expect(isHostScheduleCall(null, `mcp__${SERVER}__propose_schedule`)).toBe(
      false,
    );
  });
});
