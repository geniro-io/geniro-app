import { describe, expect, it } from 'vitest';

import {
  HOST_GOALS_TOOL,
  HOST_MONITOR_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
  HOST_TEAM_NOTE_TOOL,
  HOST_TEAM_NOTES_TOOL,
} from '../chat.types';
import { isHostRunRecordCall } from './host-run-records';

const SERVER = 'geniro';

describe('isHostRunRecordCall', () => {
  it.each([
    HOST_RECORD_OUTCOME_TOOL,
    HOST_GOALS_TOOL,
    HOST_TEAM_NOTE_TOOL,
    HOST_TEAM_NOTES_TOOL,
  ])("matches claude's and cursor's spellings of %s", (tool) => {
    expect(isHostRunRecordCall(SERVER, `mcp__${SERVER}__${tool}`)).toBe(true);
    expect(isHostRunRecordCall(SERVER, `${SERVER}-${tool}: ${tool}`)).toBe(
      true,
    );
  });

  it('leaves a tool that runs a command, another server, a bare name and no server alone', () => {
    expect(
      isHostRunRecordCall(SERVER, `mcp__${SERVER}__${HOST_MONITOR_TOOL}`),
    ).toBe(false);
    expect(
      isHostRunRecordCall(SERVER, `mcp__acme__${HOST_RECORD_OUTCOME_TOOL}`),
    ).toBe(false);
    expect(isHostRunRecordCall(SERVER, HOST_RECORD_OUTCOME_TOOL)).toBe(false);
    expect(
      isHostRunRecordCall(null, `mcp__${SERVER}__${HOST_RECORD_OUTCOME_TOOL}`),
    ).toBe(false);
  });
});
