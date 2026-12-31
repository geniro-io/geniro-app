import type { CliKind } from '../../shared/contracts';
import { CliLoginProgress } from '../components/cli-login-progress';
import { ErrorText } from '../components/error-text';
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

export interface MemberFix {
  label: string;
  run: () => void;
  /** The press signs in: a button may carry it, a warning on a card may not. */
  signsIn?: true;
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

/** The connection a fix opens the agent's window on, and the account its trouble is on. */
export interface ConnectionFocus {
  server: string;
  problem: MemberProblem;
}

/**
 * The button that fixes each kind of member problem, and the sign-in panel one
 * of them opens. Render `dialogs` once, anywhere in the screen. `onFixed`
 * fires when a sign-in settles, so the caller can read health again.
 */
export function useMemberFixes({
  apis,
  client = null,
  agentLabelOf,
  openMember,
  openAgentSettings,
  openConnections,
  onFixed,
}: {
  apis: DaemonApis | null;
  client?: DaemonClient | null;
  /** What an app is called on screen. */
  agentLabelOf: (agent: CliKind) => string;
  openMember: (memberId: string, poolMember: number | null) => void;
  openAgentSettings: () => void;
  /** Opens the window of the agent's connections, on one of them; it starts no sign-in. */
  openConnections: (memberId: string, focus: ConnectionFocus | null) => void;
  onFixed: () => void;
}): {
  fixOf: (problem: MemberProblem) => MemberFix | undefined;
  signIn: (agent: CliKind, configDir: string | null) => void;
  dialogs: React.ReactNode;
} {
  const login = useCliLogin(
    apis,
    (settled) => {
      if (settled.server === null) {
        onFixed();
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

  const signIn = (agent: CliKind, configDir: string | null): void =>
    void login.start(agent, configDir);

  const fixOf = (problem: MemberProblem): MemberFix | undefined => {
    const agent = problem.agent;
    switch (problem.kind) {
      case 'mcp_failed':
      case 'mcp_disconnected':
      case 'mcp_needs_auth':
      case 'mcp_duplicate':
      case 'mcp_geniro_problem':
        return {
          label: 'Open MCP servers',
          run: () =>
            openConnections(
              problem.memberId,
              problem.server === null
                ? null
                : { server: problem.server, problem },
            ),
        };
      case 'signed_out':
      case 'sign_in_unknown':
        if (problem.loginUnreadable === true) {
          return { label: 'Open Settings', run: openAgentSettings };
        }
        return agent === null || apis === null
          ? undefined
          : {
              label: `Sign in to ${agentLabelOf(agent)}`,
              run: () => signIn(agent, problem.configDir),
              signsIn: true,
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

  return {
    fixOf,
    signIn,
    dialogs: (
      <AccountSignInDialog login={login} onClose={() => void endSignIn()} />
    ),
  };
}
