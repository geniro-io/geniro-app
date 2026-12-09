import { describe, expect, it } from 'vitest';

import type { ToolCallMetric } from '../adapters/adapter.types';
import type { AgentAdapterRegistry } from '../services/agent-adapter.registry';
import { toolMetricOf } from './tool-metric';

const RUN = '0a1b2c3d-4e5f-6789-abcd-ef0123456789';

function claudeMetric(name: string): ToolCallMetric {
  const match = /^mcp__(.+?)__(.+)$/.exec(name);
  return match
    ? { tool: match[2] ?? name, server: match[1] ?? null }
    : { tool: name, server: null };
}

const adapters = {
  for: () => ({ toolCallMetric: claudeMetric }),
  all: () => new Map([['claude', { toolCallMetric: claudeMetric }]]),
} as unknown as AgentAdapterRegistry;

describe('toolMetricOf', () => {
  it('files geniro’s own server as geniro, under its name or the run’s older per-run one', () => {
    expect(
      toolMetricOf(adapters, RUN, 'claude', 'mcp__geniro__goals', 'mcp'),
    ).toEqual({ tool: 'goals', server: 'geniro' });
    expect(
      toolMetricOf(
        adapters,
        RUN,
        'claude',
        'mcp__geniro-0a1b2c3d__goals',
        'mcp',
      ),
    ).toEqual({ tool: 'goals', server: 'geniro' });
  });

  it('keeps another run’s per-run name as a server of its own', () => {
    expect(
      toolMetricOf(
        adapters,
        RUN,
        'claude',
        'mcp__geniro-ffffffff__goals',
        'mcp',
      ),
    ).toEqual({ tool: 'goals', server: 'geniro-ffffffff' });
  });
});
