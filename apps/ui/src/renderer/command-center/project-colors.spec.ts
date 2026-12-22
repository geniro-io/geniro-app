import { describe, expect, it } from 'vitest';

import { PROFILE_COLORS } from '../../shared/contracts';
import { projectColorsOf } from './project-colors';

describe('projectColorsOf', () => {
  it('gives each project on the graph its own colour, in the order of their names', () => {
    expect(
      projectColorsOf([
        { id: 'p-web', name: 'Web' },
        { id: 'p-api', name: 'Api' },
        null,
        { id: 'p-web', name: 'Web' },
        undefined,
        { id: 'p-mobile', name: 'Mobile' },
      ]),
    ).toEqual([
      { id: 'p-api', name: 'Api', color: 'blue' },
      { id: 'p-mobile', name: 'Mobile', color: 'purple' },
      { id: 'p-web', name: 'Web', color: 'green' },
    ]);
  });

  it('keeps a project’s colour while the same projects stand on the graph, whatever order the threads come in', () => {
    const projects = [
      { id: 'b', name: 'Billing' },
      { id: 'c', name: 'Cache' },
    ];

    expect(projectColorsOf(projects)).toEqual(
      projectColorsOf([...projects].reverse()),
    );
  });
});

