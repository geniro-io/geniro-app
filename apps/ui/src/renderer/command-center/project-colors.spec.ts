import { describe, expect, it } from 'vitest';

import { groupColorOfFolder, projectColorsOf } from './project-colors';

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

describe('groupColorOfFolder', () => {
  it('is the colour of the nearest group that files the folder, and none where no group does', () => {
    const groups = [
      { autoCwd: '/work', color: 'blue' },
      { autoCwd: '/work/shop', color: 'orange' },
      { autoCwd: '/work/shop/admin', color: null },
      { autoCwd: null, color: 'red' },
    ] as Parameters<typeof groupColorOfFolder>[0];

    expect(groupColorOfFolder(groups, '/work/shop')).toBe('orange');
    expect(groupColorOfFolder(groups, '/work/shop/admin')).toBe('orange');
    expect(groupColorOfFolder(groups, '/work/shopping')).toBe('blue');
    expect(groupColorOfFolder(groups, '/home')).toBeUndefined();
  });
});
