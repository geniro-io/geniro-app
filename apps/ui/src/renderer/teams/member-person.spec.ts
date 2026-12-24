import { describe, expect, it } from 'vitest';

import { personOf } from './member-person';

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

  it('marks a lead that has no role', () => {
    expect(personOf('Ada', undefined, true)).toMatchObject({
      job: '',
      mark: 'Lead',
    });
  });
});
