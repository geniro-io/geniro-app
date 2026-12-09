import { describe, expect, it } from 'vitest';

import { memoryHistoryToolNames } from './memory-usage-history';

const RUN = '0a1b2c3d-4e5f-6789-abcd-ef0123456789';

describe('memoryHistoryToolNames', () => {
  it('reads every spelling of a memory call under the server name geniro', () => {
    const names = memoryHistoryToolNames(RUN);

    expect(names.get('mcp__geniro__memory_read')).toBe('memory_read');
    expect(names.get('geniro: memory_search')).toBe('memory_search');
    expect(names.get('geniro-memory_read: memory_read')).toBe('memory_read');
  });

  it('still reads the run’s own per-run name on older rows, and no other run’s', () => {
    const names = memoryHistoryToolNames(RUN);

    expect(names.get('mcp__geniro-0a1b2c3d__memory_search')).toBe(
      'memory_search',
    );
    expect(names.get('geniro-0a1b2c3d: memory_read')).toBe('memory_read');
    expect(names.has('mcp__geniro-ffffffff__memory_read')).toBe(false);
  });
});
