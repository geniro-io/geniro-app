// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonApis } from '../daemon-api';
import type { MemberProblem } from './member-problems';
import { type MemberFix, useMemberFixes } from './use-member-fixes';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function problem(over: Partial<MemberProblem>): MemberProblem {
  return {
    key: 'k',
    memberId: 'ada',
    kind: 'signed_out',
    level: 'warning',
    message: 'm',
    agent: 'claude',
    configDir: null,
    server: null,
    servers: [],
    poolMember: null,
    ...over,
  };
}

interface Mounted {
  fixOf: (p: MemberProblem) => MemberFix | undefined;
  openMember: ReturnType<typeof vi.fn>;
  openAgentSettings: ReturnType<typeof vi.fn>;
  openConnections: ReturnType<typeof vi.fn>;
}

function mount(apis: DaemonApis | null): Mounted {
  const openMember = vi.fn();
  const openAgentSettings = vi.fn();
  const openConnections = vi.fn();
  const mounted = {
    openMember,
    openAgentSettings,
    openConnections,
  } as Mounted;
  function Probe(): React.JSX.Element {
    const { fixOf, dialogs } = useMemberFixes({
      apis,
      agentLabelOf: (agent) => agent,
      openMember,
      openAgentSettings,
      openConnections,
      onFixed: () => {},
    });
    mounted.fixOf = fixOf;
    return <>{dialogs}</>;
  }
  act(() => root.render(<Probe />));
  return mounted;
}

describe('useMemberFixes', () => {
  it('starts a sign-in with the member’s agent and profile for a signed-out CLI', async () => {
    const startCliLogin = vi.fn(() =>
      Promise.resolve({
        id: 's1',
        status: 'waiting',
        url: null,
        message: null,
      }),
    );
    const apis = { cliAuth: { startCliLogin } } as unknown as DaemonApis;
    const { fixOf } = mount(apis);
    const fix = fixOf(
      problem({ kind: 'signed_out', agent: 'codex', configDir: '/p/work' }),
    );
    expect(fix?.label).toBe('Sign in to codex');
    await act(async () => {
      fix!.run();
    });
    expect(startCliLogin).toHaveBeenCalledWith({
      agent: 'codex',
      configDir: '/p/work',
    });
    expect(document.body.textContent).toContain('Waiting for you to finish');
  });

  it('sends an account macOS withholds the login of to Settings, never to a sign-in', () => {
    const { fixOf, openAgentSettings } = mount({} as DaemonApis);
    const fix = fixOf(
      problem({
        kind: 'sign_in_unknown',
        agent: 'claude',
        loginUnreadable: true,
      }),
    );
    expect(fix?.label).toBe('Open Settings');
    act(() => fix!.run());
    expect(openAgentSettings).toHaveBeenCalledTimes(1);
  });

  it.each(['mcp_needs_auth', 'mcp_duplicate', 'mcp_geniro_problem'] as const)(
    'opens the agent’s connections on the one named for %s, a backup’s too, and signs in to nothing',
    (kind) => {
      const startMcpLogin = vi.fn();
      const { fixOf, openConnections } = mount({
        cliAuth: { startMcpLogin },
      } as unknown as DaemonApis);
      const about = problem({
        kind,
        configDir: '/p/spare',
        server: 'sentry',
        poolMember: 2,
      });
      const fix = fixOf(about)!;
      expect(fix.signsIn).toBeUndefined();
      act(() => fix.run());
      expect(openConnections).toHaveBeenCalledWith('ada', {
        server: 'sentry',
        problem: about,
      });
      expect(startMcpLogin).not.toHaveBeenCalled();
    },
  );
});
