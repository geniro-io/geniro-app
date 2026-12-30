import { describe, expect, it } from 'vitest';

import { personOf, roleBeyond } from './member-person';

describe('personOf', () => {
  it('reads a name and a job from one label', () => {
    expect(personOf('Nick Fury · Manager', 'Routes the work.', false)).toEqual({
      name: 'Nick Fury',
      job: 'Manager',
      mark: '',
    });
  });

  it('takes the job of a plain name from the first phrase of its role, whole', () => {
    expect(
      personOf('Linus', 'Implements the plan in small, tested commits.', false)
        .job,
    ).toBe('Implements the plan in small, tested commits');
    expect(
      personOf('Ada', 'Leads the task — breaks it down.', true),
    ).toMatchObject({ job: 'Leads the task', mark: ' · lead' });
  });

  it('takes a job title from a markdown role as plain words', () => {
    expect(personOf('Ada', '**Leads** the task.', false).job).toBe(
      'Leads the task',
    );
    expect(personOf('Ada', '- **Reviews** a diff', false).job).toBe(
      'Reviews a diff',
    );
    expect(roleBeyond('**Leads** the task.', 'Leads the task')).toBeNull();
  });

  it('marks a lead that has no role', () => {
    expect(personOf('Ada', undefined, true)).toMatchObject({
      job: '',
      mark: 'Lead',
    });
  });
});

describe('roleBeyond', () => {
  it('says the whole role only where it says more than the job title', () => {
    expect(
      roleBeyond('Reviews the page. Then reports.', 'Reviews the page'),
    ).toBe('Reviews the page. Then reports.');
    expect(roleBeyond('Runs the chats.', 'Manager')).toBe('Runs the chats.');
    expect(roleBeyond('Writes the page.', 'Writes the page')).toBeNull();
    expect(roleBeyond(undefined, 'Writer')).toBeNull();
  });
});
