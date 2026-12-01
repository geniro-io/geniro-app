import { describe, expect, it } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { AgentOptionsPush } from './agent-options-push';

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '0.0.0',
  startedAt: new Date(0).toISOString(),
};

function recordingFetch(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response('{}', { status }));
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('AgentOptionsPush', () => {
  it('PUTs the switches to the daemon with the launch token', async () => {
    const http = recordingFetch();
    await new AgentOptionsPush(() => undefined, http.fetchImpl).push(HANDLE, {
      options: { claude: { browserTools: false } },
    });

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call?.url).toBe('http://127.0.0.1:47615/v1/agents/options');
    expect(call?.init.method).toBe('PUT');
    expect(call?.init.headers).toMatchObject({
      authorization: 'Bearer launch-token',
    });
    expect(JSON.parse(String(call?.init.body))).toEqual({
      options: { claude: { browserTools: false } },
    });
  });

  it('sends only switches the daemon does not already hold', async () => {
    const http = recordingFetch();
    const push = new AgentOptionsPush(() => undefined, http.fetchImpl);
    await push.push(HANDLE, { options: {} });

    await push.pushIfChanged(HANDLE, { options: {} });
    await push.pushIfChanged(HANDLE, {
      options: { claude: { browserTools: false } },
    });

    expect(http.calls).toHaveLength(2);
    expect(JSON.parse(String(http.calls[1]?.init.body))).toEqual({
      options: { claude: { browserTools: false } },
    });
  });

  it('names the refused switches and retries them on the next write', async () => {
    const reports: string[] = [];
    const refusing = recordingFetch(400);
    const push = new AgentOptionsPush(
      (m) => reports.push(m),
      refusing.fetchImpl,
    );

    await push.push(HANDLE, { options: {} });
    await push.pushIfChanged(HANDLE, { options: {} });

    expect(reports[0]).toContain('the daemon refused the agent switches (400)');
    expect(refusing.calls).toHaveLength(2);
  });
});
