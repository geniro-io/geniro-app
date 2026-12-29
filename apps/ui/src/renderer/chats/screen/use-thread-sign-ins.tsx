import { useEffect, useMemo, useRef, useState } from 'react';

import type { CliKind } from '../../../shared/contracts';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useWrittenRef } from '../../components/use-written-ref';
import { isRemoteRuntime } from '../../remote/remote-session';
import { stripFailureOf } from '../../strip-failure';
import { useMemberRegistryServers } from '../../teams/use-node-mcp';
import { useCliLogin } from '../../use-cli-login';
import {
  type FolderTrust,
  type FolderTrustTarget,
  type OpenRefusals,
  readOpenRefusals,
} from '../folder-trust';
import type { ComposerLook } from '../message-composer';
import { triedRows, unsendableRows } from '../retry-context';
import {
  accountsWithErrors,
  rowLoginOf,
  runAccountsOf,
  type SignInRow,
  signInRowsOf,
  withSignInUnderWay,
} from '../run-sign-ins';
import { signInResolverFor } from '../sign-in-resolver';
import { SignInsCard } from '../sign-ins-card';
import { canRetryRun } from '../thread-row-parts';
import { type AgentMcpScope, useAgentMcp } from '../use-agent-mcp';
import { useRunSignIns } from '../use-run-sign-ins';
import type { ChatsScreen } from './chats-screen';
import type { ShownDockCard } from './chats-shared';
import type { ChatsShellPart } from './use-chats-shell';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadPagesPart } from './use-thread-pages';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { TranscriptEntriesPart } from './use-transcript-entries';

const SIGN_INS_CARD_ID = 'sign-ins';

/** Sign-ins the open chat needs, its MCP servers, retry and folder trust. */
export function useThreadSignIns({
  screen,
  shell,
  choices,
  openRun,
  threadSearch,
  requestCards,
  vocabulary,
  teamSnapshot,
  entries,
  threadPages,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  choices: NewChatChoicesPart;
  openRun: OpenRunPart;
  threadSearch: ThreadSearchPart;
  requestCards: RequestCardsPart;
  vocabulary: ThreadVocabularyPart;
  teamSnapshot: TeamSnapshotPart;
  entries: TranscriptEntriesPart;
  threadPages: ThreadPagesPart;
}) {
  const { client, hosted } = screen;
  const { apis, compactComposer, phoneViewport, chatApi, teamApi } =
    shell;
  const { configProfiles } = choices;
  const { setError, startHostedTurn, refuseHostedTurn, activeRunIdRef } =
    openRun;
  const { activeRun, placedAgentsApi, machine } = threadSearch;
  const { transcriptRows, runStateFresh } = requestCards;
  const { wfNodes, runLead } = vocabulary;
  const { memberSettingsOffer } = teamSnapshot;
  const { dockCards } = entries;
  const { mcpScopes } = threadPages;

  // Read only while a list is actually open. The read health-checks each
  // server — it LAUNCHES the user's own MCP processes — so doing it on mount
  // meant every chat started by dialling them and showing whatever failed.
  //
  // Holds WHICH RUN's list is open rather than a bare boolean, and the gate is
  // derived. Remounting the panel per run is not enough on its own: switching
  // chats changes `cwd` in the same render the flag is still raised, so the
  // read effect fires for the NEW folder before the remount can lower it —
  // launching that folder's servers unprompted, which is the whole defect,
  // merely moved to the second chat. Derived, the gate is already false in
  // that very render.
  const [mcpOpenRunId, setMcpOpenRunId] = useState<string | null>(null);
  const mcpOpen = mcpOpenRunId !== null && mcpOpenRunId === activeRun?.id;
  const mcp = useAgentMcp(
    placedAgentsApi,
    mcpScopes,
    activeRun?.cwd ?? null,
    mcpOpen,
  );
  // Geniro's own list launches nothing, so it is read for the dock's
  // sign-ins as well as the MCP dialog and the Agents tab.
  const mcpRegistryServers = useMemberRegistryServers(
    apis.mcpRegistry,
    activeRun?.project?.id ?? null,
    client,
  );

  /**
   * A sign-in the DAEMON is running for this chat — one of its MCP servers, or
   * the CLI's own lapsed account.
   *
   * The same controller the Settings account sign-in uses, deliberately: one
   * lifecycle, one poll, one cancel. ONE INSTANCE for both of this screen's
   * flows, for the reason the hook holds a single sign-in at all — two browser
   * challenges open at once are indistinguishable in the browser, and the second
   * reads as the first having failed.
   *
   * `onSettled` dispatches on which flow settled, because the two are answered
   * by different reads: a server's by the LISTING, an account's by the CLI's own
   * status. Neither is answered by an exit status, which only says the command
   * finished.
   */
  // Read through a ref so the controller's `onSettled` is not re-created on
  // every render of the listing hook — the poll is keyed on identity, and a
  // fresh callback each tick is how one ends up never firing.
  const mcpRefreshRef = useRef<() => void>(() => undefined);
  useWrittenRef(mcpRefreshRef, mcp.refresh);
  // The NARROW re-read, for the sign-in flow alone. The daemon settles a
  // server sign-in only once its own health poll has seen the server
  // connected (`verifying` → `succeeded`), so this one read is the listing
  // catching up rather than a probe of whether it landed. Behind a ref for the
  // reason its sibling is: the controller's callbacks are keyed on identity,
  // and a fresh closure per render is how a poll ends up never firing.
  const mcpRecheckRef = useRef<(server: string) => void>(() => undefined);
  const signInsRefreshRef = useRef<() => number>(() => 0);
  const signInsTicketRef = useRef<number | null>(null);
  const login = useCliLogin(
    apis,
    (settled) => {
      const ticket = signInsRefreshRef.current();
      signInsTicketRef.current =
        settled.session.status === 'succeeded' ? ticket : null;
      if (settled.server !== null) {
        // The ONE row, never the whole folder. Re-dialling everything to answer
        // "did that sign-in land" is what made the user wait ~30s and then press
        // Reconnect themselves.
        mcpRecheckRef.current(settled.server);
      }
      // An account sign-in re-reads nothing: what it changed lives in the CLI's
      // own credential store, and this screen shows no account state to refresh.
      // The panel's own last line is the report, and the next turn is the test.
    },
    client,
  );
  // Assigned during render, like its sibling above. The scope is the SIGN-IN's
  // own CLI and the run's EFFECTIVE profile — `effectiveConfigDir`, never the
  // raw `configDir`, because that is the scope the listing beside it is keyed
  // by: a folder can pin a profile over the one the chat asked for, and asking
  // under the requested one describes a different account's server. Its own
  // doc block records what that mismatch cost the last time (15 servers against
  // 50), and an answer landed under the wrong key would simply never be seen.
  useWrittenRef(mcpRecheckRef, (server: string): void => {
    // The SIGN-IN's own scope — the CLI and the profile the flow actually ran
    // under — never the run's. They are the same thing in a 1:1 chat and
    // different in every team run, whose agents carry profiles of their
    // own while the run carries none: the answer then landed under the default
    // profile's key while the panel was watching the node's, so the row the
    // user had just signed into never moved and only a full re-dial (or the
    // Reconnect they pressed themselves) corrected it. REPORTED as "он не
    // сразу обновляется после того, как логин был завершён… мне нужно ждать
    // очень долго, пока обновится UI".
    const target = login.login ?? login.starting;
    if (target === null) {
      return;
    }
    void mcp.recheck(
      { agent: target.kind, configDir: target.configDir },
      server,
    );
  });

  /**
   * Take the panel down once the LISTING says the server is authorized.
   *
   * The panel's instruction is about work still to do — finish in the
   * browser — and the moment the row stops saying
   * `needs_auth` that work is done. Nothing was clearing it, so the sentence
   * sat under a row that had just gone green: REPORTED as "it moved to top —
   * but now i see this", with the instruction still there beside a connected
   * server. Before the wording fix it was the same defect wearing a tick.
   *
   * The LISTING is the authority, exactly as `onSettled` already treats it —
   * never the exit status, and never a timer. So this needs no new read: the
   * re-check the settle already runs is what moves the row, and this only
   * watches the answer.
   *
   * Bounded to a server sign-in that is OVER. While one is in flight the panel
   * is the only thing on screen saying so, and a row that has not moved yet is
   * exactly when the user needs it.
   */
  useEffect(() => {
    const server = login.login?.server ?? null;
    if (server === null || login.login === null) {
      return;
    }
    const settled =
      login.login.session.status === 'succeeded' ||
      login.login.session.status === 'failed' ||
      login.login.session.status === 'cancelled';
    if (!settled) {
      return;
    }
    // Any scope's listing may carry the row — the dialog shows one at a time,
    // but which one is the caller's business, not this effect's.
    const stillNeedsAuth = [...mcp.byScope.values()].some((listing) =>
      listing.servers.some(
        (row) => row.name === server && row.status === 'needs_auth',
      ),
    );
    const known = [...mcp.byScope.values()].some((listing) =>
      listing.servers.some((row) => row.name === server),
    );
    // `known` guards the window in which the refresh has replaced the listing
    // and the row has not arrived yet: absent is not the same as authorized,
    // and dismissing on it would close the panel on a reading nobody has.
    if (known && !stillNeedsAuth) {
      login.dismiss();
    }
  }, [login, mcp.byScope]);

  // A sign-in the daemon REFUSED never becomes a session, so the controller's
  // own panel — which only exists once there is one — has nowhere to show it.
  // Without this the press is silent: the button appears to do nothing, which
  // is precisely the failure the progress panel was added to end.
  useEffect(() => {
    if (login.error !== null) {
      setError(login.error);
    }
  }, [login.error]);

  /**
   * Sign one CLI in to one MCP server, WITHOUT opening a terminal window.
   *
   * The window was never the mechanism — `mcp login` refuses a piped stdin, so
   * a terminal was simply where a TTY could be found, and the daemon now
   * allocates one itself (`AgentCommandOptions.pty`). What the user gets
   * instead is the browser tab the CLI opens and a progress panel in the dialog
   * they pressed the button in, which is the reported ask: "it should take us
   * straight to the browser, not open a shell".
   *
   * The listing is re-read when the flow SETTLES rather than here — see the
   * controller's `onSettled` — because whether the server is now authenticated
   * is the listing's answer, never an exit code's, and re-dialling while the
   * consent page is still open would ask before there was anything to ask
   * about.
   */
  const signInToMcpServer = useLatestCallback(
    async (scope: AgentMcpScope, server: string) => {
      // The RUN's folder, exactly as the listing beside it was taken in — never
      // the composer's `folder`, which is where the NEXT chat would start. A
      // server name resolves against the directory the CLI runs in, so signing
      // in from the other one authenticates a different server or none.
      const cwd = activeRun?.cwd ?? null;
      if (!cwd) {
        // The route needs a folder and this one has none — a run can carry no
        // working directory at all. Said rather than swallowed: the button
        // would otherwise do nothing at all when pressed.
        //
        // Not reachable from today's panel, and deliberately kept anyway: the
        // listing that renders this button is itself gated on the run's folder
        // (`useAgentMcp`), so a folderless run has no rows to press. What the
        // spec pins is that absence, not this message — the day a caller
        // reaches the handler another way, this is the answer it gets.
        setError(
          `${server} is configured per folder, and this chat has no folder to sign in from`,
        );
        return;
      }
      await login.startMcp({
        kind: scope.agent,
        server,
        cwd,
        // The profile the LISTING was taken under — the row's own scope, not
        // the run's. A server is authorized INSIDE a config directory, so
        // signing in under a different one leaves the row exactly as
        // unauthenticated as it was.
        //
        // It was the RUN's (`effectiveConfigDir(activeRun)`), which is right
        // for a 1:1 chat and null for every TEAM run — a team carries
        // no profile of its own, its agents do. So the agents panel listed a
        // node's servers under `.claude-manifest-lab` and the press signed in
        // under the DEFAULT profile, where that server does not exist: the CLI
        // failed at once, the POST errored, and the button did nothing at all.
        // REPORTED as "я нажал на Sign In, и ничего не происходит", with the
        // same press working on the Teams page, which had always passed the
        // node's own profile. Reconstructed from the daemon's log: three
        // presses at 14:20–14:22 carried `cwd` and no `configDir` and started
        // no session, while the Teams-page presses beside them carried the
        // profile and were polled to completion.
        configDir: scope.configDir,
      });
    },
    [login, activeRun],
  );

  /**
   * Sign one CLI itself back in, WITHOUT opening a terminal window.
   *
   * The account, not one of its MCP servers — {@link signInToMcpServer} above
   * fixes a server the CLI could not authenticate, this fixes the CLI's own
   * lapsed session, and the wrong one sends the user to a command that cannot
   * fix what they hit.
   *
   * REPORTED as "after click on sign in - it will open terminal. and after
   * redirect and auth nothing will happens". It used to resolve the invocation
   * and hand it to the user's terminal, which put the only surface that knows
   * how the sign-in is going outside the app entirely: nothing in geniro was
   * watching that window, so a finished browser round-trip changed nothing on
   * screen and the failed turn sat there looking exactly as it had. The daemon
   * has run this flow itself since the Settings card stopped opening a shell
   * (`/v1/auth/login` — it allocates the pty, reads the CLI's own output, and
   * takes a pasted code); this was the last caller still going out to one.
   *
   * The run's CONFIG DIRECTORY is passed, and it is the one thing here that is
   * not machine-wide: credentials live in that folder, so a chat pointed at a
   * second profile must be signed in THERE. Without it the user signs into
   * their default account and watches the same turn fail again — which is
   * exactly the failure this control exists to end.
   */
  const signInToCli = useLatestCallback(
    async (kind: CliKind, configDir: string | null) => {
      await login.start(kind, configDir);
    },
    [login],
  );

  const runAccounts = useMemo(
    () =>
      machine !== null
        ? []
        : runAccountsOf(
            {
              teamId: activeRun?.teamId,
              agentKind: activeRun?.agentKind,
              configDir: activeRun?.configDir,
            },
            wfNodes.agents,
          ),
    [
      machine,
      activeRun?.teamId,
      activeRun?.agentKind,
      activeRun?.configDir,
      wfNodes.agents,
    ],
  );
  const askedAccounts = useMemo(
    () => accountsWithErrors(runAccounts, transcriptRows),
    [runAccounts, transcriptRows],
  );
  const runSignIns = useRunSignIns(apis.cliAuth, askedAccounts, client);
  useWrittenRef(signInsRefreshRef, runSignIns.refresh);
  const recheckSavedLogin = useLatestCallback(
    async ({
      agent,
      configDir,
    }: {
      agent: CliKind;
      configDir: string | null;
    }): Promise<boolean> =>
      (
        await apis.cliAuth.checkSavedLogin({
          cliAccount: { agent, configDir },
        })
      ).loginUnreadable,
    [apis],
  );
  /**
   * The transcript's own sign-in, resolved per ROW — each signs in the
   * account its own turn ran on. See `signInResolverFor`. What it
   * offers follows the same reading the sign-ins card draws.
   *
   * Keyed on the run's primitives, never on `activeRun` itself: that object is
   * replaced on every status announce, and a new resolver re-renders every row
   * reading the context.
   */
  const resolveSignIn = useMemo(
    () =>
      signInResolverFor({
        teamId: activeRun?.teamId,
        agentKind: activeRun?.agentKind,
        configDir: activeRun?.configDir,
        teamAgents: wfNodes.agents,
        accountOf: (agent, configDir) => ({
          agent,
          login: rowLoginOf(runSignIns.needed, { agent, configDir }),
          signIn: () => void signInToCli(agent, configDir),
          recheck: () => recheckSavedLogin({ agent, configDir }),
        }),
      }),
    [
      activeRun?.teamId,
      activeRun?.agentKind,
      activeRun?.configDir,
      wfNodes.agents,
      runSignIns.needed,
      signInToCli,
      recheckSavedLogin,
    ],
  );
  const signingKind = login.login?.kind ?? null;
  const signingConfigDir = login.login?.configDir ?? null;
  const signingServer = login.login?.server ?? null;
  const signingStatus = login.login?.session.status ?? null;
  useEffect(() => {
    const ticket = signInsTicketRef.current;
    if (
      ticket === null ||
      signingStatus !== 'succeeded' ||
      runSignIns.answeredThrough < ticket
    ) {
      return;
    }
    const serverStillAsks =
      signingServer !== null &&
      (runSignIns.needed?.mcpServers ?? []).some(
        (entry) =>
          entry.agent === signingKind &&
          entry.configDir === signingConfigDir &&
          entry.server === signingServer,
      );
    if (serverStillAsks) {
      return;
    }
    signInsTicketRef.current = null;
    login.dismiss();
  }, [
    login,
    signingKind,
    signingConfigDir,
    signingServer,
    signingStatus,
    runSignIns.answeredThrough,
    runSignIns.needed,
  ]);
  const signInRows = useMemo(
    () =>
      withSignInUnderWay(
        signInRowsOf({
          accounts: runAccounts,
          needed: runSignIns.needed,
          registry: mcpRegistryServers.servers,
          projectDisabled: mcpRegistryServers.projectDisabled ?? [],
          members: activeRun?.teamId ? wfNodes.agents : null,
        }),
        signingKind === null || signingStatus === null
          ? null
          : {
              kind: signingKind,
              configDir: signingConfigDir,
              server: signingServer,
              status: signingStatus,
            },
        runAccounts,
      ),
    [
      runAccounts,
      runSignIns.needed,
      mcpRegistryServers.servers,
      mcpRegistryServers.projectDisabled,
      activeRun?.teamId,
      wfNodes.agents,
      signingKind,
      signingConfigDir,
      signingServer,
      signingStatus,
    ],
  );
  const dockShown = useMemo(
    (): ShownDockCard[] =>
      // Open requests arrive with the state read: a card listed before them holds the dock's tab.
      !runStateFresh || signInRows.length === 0
        ? dockCards
        : [
            {
              id: SIGN_INS_CARD_ID,
              kind: 'sign-ins',
              count: signInRows.length,
              rows: signInRows,
            },
            ...dockCards,
          ],
    [runStateFresh, signInRows, dockCards],
  );
  const docked = dockShown.length > 0;
  /** The composer shows a model button, so a phone's empty field, which puts it away, offers it in +. */
  const settingsOffered =
    activeRun !== null &&
    hosted?.hideRunSettings !== true &&
    (activeRun.teamId === null
      ? Boolean(activeRun.agentKind)
      : wfNodes.triggers[0] !== undefined &&
        memberSettingsOffer !== null &&
        memberSettingsOffer.targetOf(wfNodes.triggers[0].id) !== null);
  const composerLook: ComposerLook =
    compactComposer || phoneViewport ? 'line' : 'thread';
  const renderSignInsCard = (rows: readonly SignInRow[]): React.JSX.Element => (
    <SignInsCard
      rows={rows}
      login={login}
      profiles={configProfiles}
      registryApi={isRemoteRuntime() ? null : apis.mcpRegistry}
      onRecheck={recheckSavedLogin}
      remote={isRemoteRuntime()}
    />
  );

  // A saved team's run has no single conversation to reopen, and the daemon
  // refuses it.
  const retries = activeRun !== null && canRetryRun(activeRun);
  const led = Boolean(activeRun?.teamId);
  /**
   * Reopen the ACTIVE run's conversation after a failed turn — the transcript's
   * Retry, bound the way its sign-in neighbour is.
   *
   * Null when there is no open run, or no daemon to ask. Whether the reopen can
   * SUCCEED is deliberately not decided here (see `RetryContext`): the daemon
   * refuses a chat with no session to resume, an archived one and a busy one,
   * and it writes a real sentence for each — which is what `daemonErrorDetail`
   * puts on screen, on the same rule the approval chip follows for RUN_BUSY.
   */
  const retryActiveRun = useMemo(() => {
    const runId = activeRun?.id;
    if (runId === undefined || !chatApi || !teamApi || !retries) {
      return null;
    }
    return (seq: number) => {
      void (async () => {
        const raised = await startHostedTurn(runId);
        try {
          await (led
            ? teamApi.retryAgentChat({ runId, retryChatDto: { seq } })
            : chatApi.retryChat({ runId, retryChatDto: { seq } }));
        } catch (err) {
          if (raised) {
            refuseHostedTurn();
          }
          setError(stripFailureOf(err, { action: 'retry the turn' }));
        }
      })();
    };
  }, [
    activeRun?.id,
    retries,
    led,
    chatApi,
    teamApi,
    startHostedTurn,
    refuseHostedTurn,
    setError,
  ]);
  const triedKey = useMemo(
    () =>
      JSON.stringify([
        ...triedRows(transcriptRows),
        ...(runLead === null ? [] : unsendableRows(transcriptRows, runLead)),
      ]),
    [transcriptRows, runLead],
  );
  const retryOffer = useMemo(
    () =>
      retryActiveRun === null
        ? null
        : {
            retry: retryActiveRun,
            tried: new Set(JSON.parse(triedKey) as number[]),
          },
    [retryActiveRun, triedKey],
  );

  // Keyed by what is open rather than by the rows, so a row arriving never
  // redraws every row that reads this.
  const openRefusalsKey = useMemo(
    () => JSON.stringify(readOpenRefusals(transcriptRows, runLead)),
    [transcriptRows, runLead],
  );
  const trustFolder = useLatestCallback(
    async (target: FolderTrustTarget): Promise<void> => {
      const runId = activeRun?.id;
      if (runId === undefined || !chatApi || !teamApi) {
        setError('Geniro is not connected to its daemon yet.');
        return;
      }
      setError(null);
      let raised = false;
      try {
        raised = target.kind === 'turn' && (await startHostedTurn(runId));
        if (target.kind === 'call') {
          await teamApi.trustTeamCallFolder({
            runId,
            memberId: target.memberId,
            callId: target.callId,
          });
        } else if (activeRun?.teamId) {
          await teamApi.trustTeamRunFolder({
            runId,
            trustFolderDto: { seq: target.seq },
          });
        } else {
          await chatApi.trustChatFolder({
            runId,
            trustFolderDto: { seq: target.seq },
          });
        }
      } catch (err) {
        if (raised) {
          refuseHostedTurn();
        }
        if (activeRunIdRef.current === runId) {
          setError(stripFailureOf(err, { action: 'trust the folder' }));
        }
      }
    },
    [
      activeRun?.id,
      activeRun?.teamId,
      chatApi,
      teamApi,
      startHostedTurn,
      refuseHostedTurn,
    ],
  );
  const folderTrust = useMemo(
    (): FolderTrust => ({
      ...(JSON.parse(openRefusalsKey) as OpenRefusals),
      trust: trustFolder,
    }),
    [openRefusalsKey, trustFolder],
  );

  return {
    docked,
    dockShown,
    composerLook,
    settingsOffered,
    mcp,
    mcpRegistryServers,
    signInToMcpServer,
    login,
    setMcpOpenRunId,
    resolveSignIn,
    retryOffer,
    folderTrust,
    renderSignInsCard,
  };
}

export type ThreadSignInsPart = ReturnType<typeof useThreadSignIns>;
