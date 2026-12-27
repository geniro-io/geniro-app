import { describe, expect, it } from 'vitest';

import { groupColorOfProject, projectColorsOf } from './project-colors';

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

describe('groupColorOfProject', () => {
  const groups = [
    { id: 'work', autoCwd: '/work', color: 'blue' },
    { id: 'shop', autoCwd: '/work/shop', color: 'orange' },
    { id: 'admin', autoCwd: '/work/shop/admin', color: null },
    { id: 'own', autoCwd: null, color: 'red' },
  ] as Parameters<typeof groupColorOfProject>[0];

  it('is the colour of the nearest group that files the folder, and none where no group does', () => {
    const colorOf = (folder: string) =>
      groupColorOfProject(groups, { groupId: null, folder });
    expect(colorOf('/work/shop')).toBe('orange');
    expect(colorOf('/work/shop/admin')).toBe('orange');
    expect(colorOf('/work/shopping')).toBe('blue');
    expect(colorOf('/home')).toBeUndefined();
  });

  it('is the colour of the group the project names first, unless that group has none or is gone', () => {
    const colorOf = (groupId: string | null) =>
      groupColorOfProject(groups, { groupId, folder: '/work/shop' });
    expect(colorOf('own')).toBe('red');
    expect(colorOf('admin')).toBe('orange');
    expect(colorOf('gone')).toBe('orange');
    expect(colorOf(null)).toBe('orange');
  });
});
