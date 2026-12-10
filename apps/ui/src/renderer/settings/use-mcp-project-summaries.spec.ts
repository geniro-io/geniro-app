import { describe, expect, it } from 'vitest';

import { aRegistryServer } from '../__fixtures__/mcp-registry';
import { summaryOf } from './use-mcp-project-summaries';

describe('summaryOf', () => {
  it('counts a global server once when the project has its own of that name', () => {
    expect(
      summaryOf({
        servers: [
          aRegistryServer({ id: 'global/linear', name: 'linear' }),
          aRegistryServer({
            id: 'project/p1/linear',
            scope: 'project',
            projectId: 'p1',
            name: 'linear',
          }),
        ],
        projectDisabled: [],
      }).on,
    ).toBe(1);
  });

  it('leaves out a server off for every agent and one the project switched off, and names the latter', () => {
    const summary = summaryOf({
      servers: [
        aRegistryServer({ id: 'global/linear', name: 'linear' }),
        aRegistryServer({ id: 'global/github', name: 'github' }),
        aRegistryServer({
          id: 'global/notion',
          name: 'notion',
          status: 'disabled',
        }),
      ],
      projectDisabled: ['github'],
    });

    expect(summary.on).toBe(1);
    expect(summary.disabled).toEqual(['github']);
  });
});
