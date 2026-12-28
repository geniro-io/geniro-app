import { describe, expect, it } from 'vitest';

import { agentsInProject, projectTeamSlug } from './project-members';

const shared = { projectId: null, basedOn: null, insteadOf: null };

describe('who works in a project', () => {
  it('leaves out the shared agent its own one stands in for', () => {
    const members = agentsInProject(
      { id: 'web', agentId: 'ada' },
      [
        { id: 'ada', ...shared },
        { id: 'ada-web', projectId: 'web', basedOn: 'ada', insteadOf: null },
      ],
      [],
    );

    expect([...members]).toEqual(['ada-web']);
  });

  it('runs the project’s own team in place of the chosen one, and none where two stand in', () => {
    const own = {
      slug: 'crew-web',
      projectId: 'web',
      basedOn: 'crew',
      insteadOf: null,
    };
    const project = { id: 'web', teamSlug: 'crew' };

    expect(projectTeamSlug(project, [{ slug: 'crew', ...shared }, own])).toBe(
      'crew-web',
    );
    expect(
      projectTeamSlug(project, [own, { ...own, slug: 'crew-two' }]),
    ).toBeNull();
  });
});
