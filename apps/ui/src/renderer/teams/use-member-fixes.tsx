import { useEffect, useRef, useState } from 'react';

import type { CliKind } from '../../shared/contracts';
import { mcpConfigActions } from '../chats/mcp-config-actions';
import {
  CliLoginProgress,
  CliServerLoginProgress,
} from '../components/cli-login-progress';
import { ErrorText } from '../components/error-text';
import { McpDialogButton } from '../components/mcp-dialog-button';
import { Dialog } from '../components/ui/dialog';
import { useLatestCallback } from '../components/use-latest-callback';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import {
  type CliLoginController,
  isLoginOver,
  useCliLogin,
} from '../use-cli-login';
import type { MemberProblem } from './member-problems';
import { type MemberRegistry, withNodeSwitches } from './node-mcp-switches';
import { useNodeMcp } from './use-node-mcp';

export interface MemberFix {
  label: string;
  run: () => void;
}

/** The switches a member or a pool member lays over its CLI servers, with its Geniro servers. */
export interface McpWindowParts {
  mcpDisabled?: readonly string[];
  registry?: MemberRegistry;
  onSetEnabled?: (server: string, enabled: boolean) => void;
}

interface McpTarget extends McpWindowParts {
  agent: CliKind;
  configDir: string | null;
}

/** The pool member's dialog a fix opened: read again on every render, so its switches follow the team. */
interface McpRequest {
  problem: MemberProblem;
  agent: CliKind;
}

/** A request to open a member's own MCP window, with the sign-in of a named server when there is one. */
export interface MemberMcpOpen {
  memberId: string;
  agent: CliKind;
  configDir: string | null;
  server: string | null;
}

function McpFixDialog({
  apis,
  target,
  login,
  settledToken,
  onClose,
}: {
  apis: DaemonApis;
  target: McpTarget;
  login: CliLoginController;
  settledToken: number;
  onClose: () => void;
}): React.JSX.Element {
  const mcp = useNodeMcp(apis.agents, target.agent, target.configDir);
  const seenToken = useRef(settledToken);
  const refresh = mcp.refresh;
  useEffect(() => {
    if (seenToken.current !== settledToken) {
      seenToken.current = settledToken;
      refresh();
    }
  }, [settledToken, refresh]);
  return (
    <McpDialogButton
      variant="chip"
      className="hidden"
      title="Connections"
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      listing={withNodeSwitches(
        mcp.listing,
        target.mcpDisabled,
        target.registry?.movedNames,
      )}
      registry={target.registry}
      onSetEnabled={target.onSetEnabled}
      switches={{ of: 'agent' }}
      loading={mcp.loading}
      hint={
        target.configDir
          ? 'The servers in this profile’s own config directory.'
          : 'Global servers.'
      }
      onRefresh={mcp.refresh}
      onSignIn={(server) =>
        void login.startMcp({
          kind: target.agent,
          server,
          configDir: target.configDir,
        })
      }
      signingIn={login.starting?.server ?? login.login?.server ?? null}
      loginServer={login.login?.server ?? null}
      loginPanel={<CliServerLoginProgress login={login} />}
      configActions={mcpConfigActions(apis.agents, {
        agent: target.agent,
        configDir: target.configDir,
      })}
    />
  );
}

function AccountSignInDialog({
  login,
  onClose,
}: {
  login: CliLoginController;
  onClose: () => void;
}): React.JSX.Element {
  const account =
    login.login !== null && login.login.server === null ? login.login : null;
  const starting = login.starting !== null && login.starting.server === null;
  const refused =
    login.errorTarget !== null && login.errorTarget.server === null;
  return (
    <Dialog
      open={account !== null || starting || refused}
      onClose={onClose}
      title="Sign in"
      className="max-w-md">
      {account !== null ? (
        <CliLoginProgress
          session={account.session}
          onSubmitCode={(code) => void login.submitCode(code)}
          onCancel={() => void login.cancel()}
          onDismiss={onClose}
          error={login.error}
          variant="inline"
          scope="account"
        />
      ) : starting ? (
        <p className="text-sm text-muted-foreground">Starting sign-in…</p>
      ) : (
        <ErrorText>{login.error}</ErrorText>
      )}
    </Dialog>
  );
}

/**
 * The button that fixes each kind of member problem, and the dialogs those
 * buttons open (the shared MCP dialog, the sign-in panel). Render `dialogs`
 * once, anywhere in the screen. `onFixed` fires when a sign-in settles and when
 * the MCP dialog closes, so the caller can read health again.
 */
export function useMemberFixes({
  apis,
  client = null,
  agentLabelOf,
  openMember,
  openAgentSettings,
  openMcpServers,
  openMemberMcp,
  poolMcpWindowOf,
  onFixed,
}: {
  apis: DaemonApis | null;
  client?: DaemonClient | null;
  /** What an app is called on screen. */
  agentLabelOf: (agent: CliKind) => string;
  openMember: (memberId: string, poolMember: number | null) => void;
  openAgentSettings: () => void;
  /** Opens the MCP servers page, where Geniro's own servers are fixed. */
  openMcpServers: () => void;
  /** Opens the member's own MCP window on its screen; a named server's sign-in starts there. */
  openMemberMcp: (request: MemberMcpOpen) => void;
  /** The switches and Geniro servers of the pool member a problem belongs to. */
  poolMcpWindowOf: (problem: MemberProblem) => McpWindowParts;
  onFixed: () => void;
}): {
  fixOf: (problem: MemberProblem) => MemberFix | undefined;
  dialogs: React.ReactNode;
} {
  const [mcpTarget, setMcpTarget] = useState<McpRequest | null>(null);
  const [settledToken, setSettledToken] = useState(0);
  const login = useCliLogin(
    apis,
    (settled) => {
      if (settled.server === null) {
        onFixed();
      } else {
        setSettledToken((token) => token + 1);
      }
    },
    client,
  );

  const endSignIn = useLatestCallback(async (): Promise<void> => {
    if (login.login !== null && !isLoginOver(login.login.session)) {
      await login.cancel();
    }
    login.dismiss();
  }, [login]);

  const closeMcp = useLatestCallback(() => {
    setMcpTarget(null);
    void endSignIn();
    onFixed();
  }, [endSignIn, onFixed]);

  const openMcp = (
    problem: MemberProblem,
    agent: CliKind,
    server: string | null,
  ): void => {
    if (problem.poolMember === null) {
      openMemberMcp({
        memberId: problem.memberId,
        agent,
        configDir: problem.configDir,
        server,
      });
      return;
    }
    setMcpTarget({ problem, agent });
    if (server !== null) {
      void login.startMcp({
        kind: agent,
        server,
        configDir: problem.configDir,
      });
    }
  };

  const fixOf = (problem: MemberProblem): MemberFix | undefined => {
    const agent = problem.agent;
    switch (problem.kind) {
      case 'mcp_failed':
      case 'mcp_disconnected':
        return agent === null || apis === null
          ? undefined
          : {
              label: 'Open Connections',
              run: () => openMcp(problem, agent, null),
            };
      case 'mcp_needs_auth':
        return agent === null || apis === null
          ? undefined
          : {
              label:
                problem.server === null
                  ? 'Open Connections'
                  : `Sign in to ${problem.server}`,
              run: () => openMcp(problem, agent, problem.server),
            };
      case 'mcp_duplicate':
        return agent === null || apis === null
          ? undefined
          : {
              label: 'Open Connections',
              run: () => openMcp(problem, agent, problem.server),
            };
      case 'mcp_geniro_problem':
        return { label: 'Open Connections', run: openMcpServers };
      case 'signed_out':
      case 'sign_in_unknown':
        if (problem.loginUnreadable === true) {
          return { label: 'Open Settings', run: openAgentSettings };
        }
        return agent === null || apis === null
          ? undefined
          : {
              label: `Sign in to ${agentLabelOf(agent)}`,
              run: () => void login.start(agent, problem.configDir),
            };
      case 'cli_missing':
      case 'cli_unknown':
        return { label: 'Open Settings', run: openAgentSettings };
      case 'profile_missing':
        return {
          label: 'Choose account',
          run: () => openMember(problem.memberId, problem.poolMember),
        };
      case 'model_not_offered':
        return {
          label: 'Choose model',
          run: () => openMember(problem.memberId, problem.poolMember),
        };
      case 'effort_not_offered':
        return {
          label: 'Choose thinking',
          run: () => openMember(problem.memberId, problem.poolMember),
        };
      case 'no_trigger':
      case 'stage_member_missing':
        return undefined;
      default: {
        const unhandled: never = problem.kind;
        return unhandled;
      }
    }
  };

  const dialogs = (
    <>
      {apis !== null && mcpTarget !== null ? (
        <McpFixDialog
          apis={apis}
          target={{
            agent: mcpTarget.agent,
            configDir: mcpTarget.problem.configDir,
            ...poolMcpWindowOf(mcpTarget.problem),
          }}
          login={login}
          settledToken={settledToken}
          onClose={closeMcp}
        />
      ) : null}
      <AccountSignInDialog login={login} onClose={() => void endSignIn()} />
    </>
  );

  return { fixOf, dialogs };
}
