import { describe, expect, it } from 'vitest';

import { aRegistryServer } from '../__fixtures__/mcp-registry';
import { trackersIn, unavailableIn } from './tracker-reach';

const linear = aRegistryServer({ tracker: 'linear' });
const WEB = { id: 'web', name: 'Web', disabled: [] };

const servers = (
  ...rows: Parameters<typeof aRegistryServer>[0][]
): (typeof linear)[] => rows.map((row) => aRegistryServer(row));

describe('which trackers a project reads through', () => {
  it('gives a project no global tracker whose name it uses for a server of its own', () => {
    const around = {
      servers: [
        linear,
        ...servers({ id: 'web/linear', projectId: 'web', tracker: null }),
      ],
      projects: [WEB],
    };

    expect(trackersIn(around, ['web'])).toEqual([]);
    expect(trackersIn(around, ['web', 'app'])).toEqual([linear]);
    const here = { remote: false, project: 'Web' };
    expect(unavailableIn(around, 'web', 'linear', here)).not.toBeNull();
    expect(unavailableIn(around, 'app', 'linear', here)).toBeNull();
  });

  it('counts a server of a daemon that knows no trackers as none', () => {
    const { tracker: _, ...old } = linear;
    expect(
      trackersIn({ servers: [old as typeof linear], projects: [] }, ['web']),
    ).toEqual([]);
  });

  it('sends a phone to the Mac for a sign-in, and lets it switch a tracker back on', () => {
    const phone = { remote: true, project: 'Web' };
    const signedOut = servers({ tracker: 'linear', status: 'needs_sign_in' });
    expect(
      unavailableIn(
        { servers: signedOut, projects: [WEB] },
        'web',
        'linear',
        phone,
      ),
    ).toMatchObject({ detail: expect.stringContaining('Mac'), remedy: null });
    expect(
      unavailableIn(
        { servers: [linear], projects: [{ ...WEB, disabled: ['linear'] }] },
        'web',
        'linear',
        phone,
      ),
    ).toMatchObject({ remedy: 'connections' });
  });
});
