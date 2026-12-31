import { describe, expect, it } from 'vitest';

import { aSavedAgent } from '../__fixtures__/saved-agents';
import { type NamedPlaceFacts, namedPlaceOf } from './named-place';

const ADA = aSavedAgent('ada', {}, { location: 'machine:ada' });
const BOB = aSavedAgent('bob');

describe('namedPlaceOf', () => {
  it.each<[string, Partial<NamedPlaceFacts>, [string | null, string, boolean]]>(
    [
      [
        'its own word over everybody’s',
        { location: 'machine:own', epic: 'machine:epic', target: 'agent:ada' },
        ['machine:own', 'Same as initiative', true],
      ],
      [
        'this Mac where that was chosen',
        { location: 'mac', target: 'agent:ada' },
        [null, 'Same as agent', true],
      ],
      [
        'its initiative before its agent',
        { epic: 'mac', target: 'agent:ada' },
        [null, 'Same as initiative', false],
      ],
      [
        'its agent before its project',
        { target: 'agent:ada' },
        ['machine:ada', 'Same as agent', false],
      ],
      [
        'its project where its agent has no place',
        { target: 'agent:bob' },
        ['machine:project', 'Same as project', false],
      ],
      [
        'its project for a team',
        { target: 'team:dev' },
        ['machine:project', 'Same as project', false],
      ],
      [
        'this Mac where nobody names a place',
        {
          target: 'agent:bob',
          project: { id: 'p1', target: null, location: null },
        },
        [null, 'Same as agent', false],
      ],
    ],
  )('takes %s', (_, over, [location, inherited, own]) => {
    expect(
      namedPlaceOf({
        location: null,
        target: null,
        project: { id: 'p1', target: null, location: 'machine:project' },
        library: { agents: [ADA, BOB], teams: [] },
        ...over,
      }),
    ).toMatchObject({ location, inherited, own });
  });
});
