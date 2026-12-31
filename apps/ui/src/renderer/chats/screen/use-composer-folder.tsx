import { type RefObject, useEffect, useRef, useState } from 'react';

import { CLI_KINDS, type CliKind } from '../../../shared/contracts';
import { useLatestCallback } from '../../components/use-latest-callback';
import { reportRendererIssue } from '../../debug/report-ui-errors';
import { RemoteChannelDeniedError } from '../../remote/install-remote-bridge';
import { currentRunSettings } from '../../run-settings';
import { clearFailureFrom, type StripFailure } from '../../strip-failure';
import { FOLDER_NEEDED_SOURCE, folderNeededStrip } from '../directory-select';
import type { PressedPlace } from '../use-new-chat-place';
import { withEntry } from '../use-remembered-picks';
import type { ChatsLater } from './chats-later';
import {
  chatGitStamp,
  FOLDER_PROJECT,
  NEW_CHAT_DRAFT,
  projectFieldOf,
} from './chats-shared';
import type { AgentFactsPart } from './use-agent-facts';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerRecipientPart } from './use-composer-recipient';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { UnsentMessagesPart } from './use-unsent-messages';

/** The folder a chat runs in, and creating the chat there. */
export function useComposerFolder({
  shell,
  composerDrafts,
  choices,
  unsentParts,
  openRun,
  recipient,
  agentFacts,
  later,
}: {
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  unsentParts: UnsentMessagesPart;
  openRun: OpenRunPart;
  recipient: ComposerRecipientPart;
  agentFacts: AgentFactsPart;
  later: RefObject<ChatsLater>;
}) {
  const { projects, projectRefs, apis, chatApi } = shell;
  const {
    composerOwnerRef,
    composerText,
    attachmentsRef,
    draftsRef,
    composerMemory,
  } = composerDrafts;
  const {
    setFolder,
    recentFolders,
    setRecentFolders,
    composerProject,
    folder,
    editPicks,
    agentKind,
    efforts,
    models,
    modelParameters,
    contextWindows,
    autoCompactPercent,
    approvalMode,
    configDir,
    setTarget,
    setComposerProject,
    setAppliedConfig,
    settingsRead,
  } = choices;
  const { unsentMessages, leaveSending } = unsentParts;
  const { setError, activeRunId, activeRunIdRef } = openRun;
  const {
    pickedHereRef,
    listedNames,
    targetGone,
    defaultDueRef,
    applyProjectDefault,
  } = recipient;
  const {
    folderPicksRef,
    readFolderSettings,
    composerApprovalCapability,
    composerConfigDirUnavailableReason,
  } = agentFacts;

  // Persist a chosen folder as the last-used default for the next new chat,
  // and remember it among the recent-folder suggestions (most recent first).
  const chooseFolder = useLatestCallback(
    (chosen: string): void => {
      setFolder(chosen);
      const next = [chosen, ...recentFolders.filter((f) => f !== chosen)].slice(
        0,
        5,
      );
      setRecentFolders(next);
      setError(clearFailureFrom(FOLDER_NEEDED_SOURCE));
      const picks = folderPicksRef.current;
      picks.started += 1;
      picks.open += 1;
      picks.refused = null;
      const pick = picks.started;
      const written = (): void => {
        picks.open -= 1;
        if (picks.open === 0) {
          readFolderSettings();
        }
      };
      void window.geniro
        .updateSettings({ projectFolder: chosen, recentFolders: next })
        .catch((err: unknown) => {
          reportRendererIssue("could not keep the new chat's folder", {
            error: String(err),
          });
          if (picks.started === pick) {
            picks.refused = {};
          }
        })
        .finally(written);
    },
    [recentFolders, setError, readFolderSettings],
  );

  const projectFolder =
    projects.find((project) => project.id === composerProject.projectId)
      ?.folder ?? '';

  // Resolve the working directory for a new chat: reuse the default, else
  // prompt. Answers the strip to show when the picker is cancelled, or when
  // this device has none (a paired phone: the dialog is the Mac's).
  const ensureFolder = useLatestCallback(
    async (
      subject: 'chat' | 'run',
    ): Promise<{ cwd: string } | { missing: StripFailure }> => {
      if (folder) {
        return { cwd: folder };
      }
      if (projectFolder !== '') {
        return { cwd: projectFolder };
      }
      let chosen: string | null;
      try {
        chosen = await window.geniro.pickProjectFolder();
      } catch (err) {
        if (err instanceof RemoteChannelDeniedError) {
          return {
            missing: folderNeededStrip(
              subject,
              recentFolders.length > 0 ? 'recents' : 'mac',
            ),
          };
        }
        throw err;
      }
      if (!chosen) {
        return { missing: folderNeededStrip(subject, 'dialog') };
      }
      chooseFolder(chosen);
      return { cwd: chosen };
    },
    [folder, chooseFolder, recentFolders, projectFolder],
  );
  /** The branch change still under way in a folder, and whether it went through. */
  const branchMoveRef = useRef<{
    cwd: string;
    branch: string | null;
    done: Promise<boolean>;
  } | null>(null);
  const trackBranchMove = useLatestCallback(
    (cwd: string, branch: string | null, done: Promise<boolean>): void => {
      const move = { cwd, branch, done };
      branchMoveRef.current = move;
      void done.finally(() => {
        if (branchMoveRef.current === move) {
          branchMoveRef.current = null;
        }
      });
    },
    [],
  );
  /**
   * Waits for a branch change still under way in `cwd`, so no agent starts on
   * a branch about to move under it. False when it was refused: the message
   * stays in its box under the strip that says why.
   */
  const branchSettled = useLatestCallback(
    async (cwd: string): Promise<boolean> =>
      branchMoveRef.current?.cwd === cwd
        ? await branchMoveRef.current.done
        : true,
    [],
  );
  const hasStartFolder = Boolean(folder) || projectFolder !== '';
  useEffect(() => {
    if (hasStartFolder) {
      setError(clearFailureFrom(FOLDER_NEEDED_SOURCE));
    }
  }, [hasStartFolder, setError]);

  /**
   * Keep a profile among the recents without making it any chat's default —
   * PER AGENT, since each CLI keeps a different layout in its directory.
   *
   * Its own function because two callers need only this half:
   * {@link chooseConfigDir} composes it with setting the default, and the open
   * chat's profile switch ({@link changeRunConfigDir}) needs the recents alone —
   * repointing one thread at another account says nothing about what the next
   * chat should open as, the same rule the model chip follows. The recents ARE
   * shared across both callers, deliberately: they are the list of profiles
   * this user works in for that CLI, and a profile reached from a chat is
   * exactly as worth offering again as one reached from the composer.
   *
   * Takes `agent` explicitly rather than reading the composer's own
   * `agentKind`, which is what {@link applyRunConfigToComposer} needs: it
   * calls this in the same tick as `changeTarget`, before that state update
   * has taken effect, so `agentKind` would still name the PREVIOUS target.
   *
   * An edit of what is held, for the same reason — this must not close over a
   * `recentConfigDirsByAgent` snapshot that a sibling call in the same tick
   * has already moved past.
   */
  const rememberConfigDir = useLatestCallback(
    (agent: CliKind, chosen: string): void => {
      editPicks('recentConfigDirs', (kept) => {
        const recent = kept[agent] ?? [];
        return recent[0] === chosen
          ? kept
          : withEntry(
              kept,
              agent,
              [chosen, ...recent.filter((p) => p !== chosen)].slice(0, 5),
            );
      });
    },
    [],
  );

  /**
   * Same shape as {@link chooseFolder}, for the optional config directory —
   * remembered as the next chat's default (under its own agent's key), and
   * kept among that agent's recents so switching between two accounts is one
   * click rather than a dialog.
   *
   * `null` (the picker's "Default profile" row) clears the default without
   * touching the recents: the user is saying THIS chat runs as the CLI's own
   * account, not that they will never use that profile again.
   *
   * Takes `agent` explicitly — see {@link rememberConfigDir} for why a
   * closure over the composer's own `agentKind` is not safe here.
   */
  const chooseConfigDir = useLatestCallback(
    (agent: CliKind, chosen: string | null): void => {
      pickedHereRef.current.add('target');
      editPicks('configDirs', (kept) => withEntry(kept, agent, chosen));
      if (chosen !== null) {
        rememberConfigDir(agent, chosen);
      }
    },
    [rememberConfigDir],
  );

  // The native dialog is the same directory picker the folder chip opens —
  // there is no profile-specific browse in the main process, and a second IPC
  // channel would only be a second name for `showOpenDialog({openDirectory})`.
  const pickConfigDir = useLatestCallback(async (): Promise<void> => {
    const chosen = await window.geniro.pickProjectFolder();
    if (chosen) {
      chooseConfigDir(agentKind, chosen);
    }
  }, [chooseConfigDir, agentKind]);

  /**
   * The effort remembered for `kind`, unless its model's own list says it has
   * no such level: the chip then reads "default", and the run starts there too.
   * The word stays remembered for a model that does take it.
   */
  const offeredEffort = (kind: CliKind): string | undefined => {
    const effort = efforts[kind];
    if (
      effort === undefined ||
      models[kind] === undefined ||
      kind !== later.current.modelKind ||
      models[kind] !== later.current.effortModel
    ) {
      return effort;
    }
    const levels = later.current.agentEfforts.efforts;
    const refused =
      levels.length > 0
        ? !levels.some((level) => level.id === effort)
        : later.current.agentEfforts.unavailableReason !== null;
    return refused ? undefined : effort;
  };

  /** The composer's chips as a new chat takes them, read when Send is pressed. */
  const composerChatFields = useLatestCallback(
    () => ({
      agentKind,
      // Omitted entirely when the composer is on the CLI default — the
      // daemon only passes `--model` when a run names one.
      ...(models[agentKind] ? { model: models[agentKind] } : {}),
      // Same rule as the model: omitted entirely on the CLI default. A CLI
      // with no effort control never has an entry, since its chip is absent.
      ...(offeredEffort(agentKind) ? { effort: offeredEffort(agentKind) } : {}),
      // Same rule again. Held true by `changeModel`, which clears the
      // remembered size whenever the model changes — the chip's own
      // rendering does not, since it draws the default sentinel for a size
      // the new model does not list while the stored word is still what
      // would be sent.
      ...(modelParameters[agentKind]
        ? { modelParameters: modelParameters[agentKind] }
        : {}),
      ...(contextWindows[agentKind]
        ? { contextWindow: contextWindows[agentKind] }
        : {}),
      ...(autoCompactPercent !== null ? { autoCompactPercent } : {}),
      // Sent only when this CLI honours the composer's pick; otherwise
      // omitted so the daemon applies its own default for that agent —
      // which is also what happens while capabilities are still loading.
      ...(composerApprovalCapability?.modes.includes(approvalMode)
        ? { approval: approvalMode }
        : {}),
      // Sent only when this CLI can actually load one — the daemon REFUSES
      // a config directory on a CLI without the mechanism (it is an
      // interactive choice, not something to silently drop), so sending a
      // directory left over from a claude chat would 400 every cursor run
      // the user started next. The chip is hidden in exactly that case, so
      // this guard and the chip read the same answer.
      ...(configDir !== null && composerConfigDirUnavailableReason === null
        ? { configDir }
        : {}),
      ...projectFieldOf(composerProject),
    }),
    // `composerApprovalCapability` belongs here: it starts undefined and only
    // fills in once capabilities load, so a callback that captured the first
    // render's value silently omitted the approval from every new run and
    // every chat opened on the daemon's default instead of the mode the chip
    // displayed. `composerConfigDirUnavailableReason` is in the list for that
    // same reason.
    [
      agentKind,
      approvalMode,
      composerApprovalCapability,
      composerConfigDirUnavailableReason,
      models,
      efforts,
      // `contextWindows` and `modelParameters` were BOTH missing here, and the
      // second is how the first was found: a pick made after this screen
      // mounted changed the state and not the captured closure, so the chip
      // showed `1m` and the run was created with nothing. Measured on the
      // model-parameter chip (`optimize_for` chosen, `model_parameters` null on
      // the row); the window has the identical shape and the identical fix.
      contextWindows,
      autoCompactPercent,
      modelParameters,
      configDir,
      composerProject,
    ],
  );

  // The folder's own project, by the rule a new run follows; asked again when
  // the projects change, so one made or moved meanwhile is seen.
  // An unanswered list keeps the choice.
  const chosenProjectGone =
    projectRefs !== null &&
    composerProject.projectId !== null &&
    (composerProject.source !== 'folder' ||
      listedNames.has(composerProject.projectId)) &&
    !projectRefs.some((project) => project.id === composerProject.projectId);
  /**
   * The new chat's team or project was deleted. An empty box falls back to the
   * default agent and the folder's own project; one that holds a message keeps
   * both, and its Send waits until the user picks who and what it is for.
   */
  const recipientGone = targetGone || chosenProjectGone;
  const settleGoneRecipient = useLatestCallback((): void => {
    const empty =
      composerOwnerRef.current === NEW_CHAT_DRAFT
        ? composerText.get() === '' && attachmentsRef.current.length === 0
        : !draftsRef.current.has(NEW_CHAT_DRAFT);
    if (targetGone && empty) {
      setTarget(CLI_KINDS[0]!);
      composerMemory.keepPicked(null);
    }
    if (chosenProjectGone) {
      setComposerProject((current) =>
        empty ? FOLDER_PROJECT : { ...current, source: 'manual' },
      );
    }
  }, []);
  useEffect(() => {
    if (recipientGone) {
      settleGoneRecipient();
    }
  }, [recipientGone, activeRunId, unsentMessages, settleGoneRecipient]);
  /** A folder picked by hand: also the answer to where a deleted project's message goes. */
  const pickChatFolder = useLatestCallback((chosen: string): void => {
    leaveSending();
    if (
      (chosenProjectGone || composerProject.source === 'folder') &&
      composerMemory.picked() === null
    ) {
      defaultDueRef.current = true;
    }
    if (chosenProjectGone) {
      setComposerProject(FOLDER_PROJECT);
    }
    if (chosen !== folder) {
      setAppliedConfig(null);
    }
    chooseFolder(chosen);
  }, []);

  const pickFolder = useLatestCallback(async (): Promise<void> => {
    const chosen = await window.geniro.pickProjectFolder();
    if (chosen) {
      pickChatFolder(chosen);
    }
  }, []);

  const folderProjectFor = composerProject.source === 'folder' ? folder : null;
  /** The folder last resolved to a project, so a default waits for this folder's. */
  const resolvedFolderRef = useRef<{
    folder: string;
    projectId: string | null;
  } | null>(null);
  const [defaultAsk, setDefaultAsk] = useState(0);
  useEffect(() => {
    if (folderProjectFor === null) {
      return;
    }
    let live = true;
    const settle = (projectId: string | null): void => {
      if (live) {
        resolvedFolderRef.current = { folder: folderProjectFor, projectId };
        setComposerProject((current) =>
          current.source === 'folder'
            ? { projectId, source: 'folder' }
            : current,
        );
      }
    };
    apis.projects
      .resolveProjectForFolder({ path: folderProjectFor })
      .then(({ project }) => settle(project?.id ?? null))
      .catch(() => settle(null));
    return () => {
      live = false;
    };
  }, [apis, folderProjectFor, projects]);
  useEffect(() => {
    if (!defaultDueRef.current || projectRefs === null || !settingsRead) {
      return;
    }
    if (
      composerProject.source === 'folder' &&
      (folder === null ||
        resolvedFolderRef.current?.folder !== folder ||
        resolvedFolderRef.current.projectId !== composerProject.projectId)
    ) {
      return;
    }
    defaultDueRef.current = false;
    applyProjectDefault(composerProject.projectId);
  }, [
    defaultAsk,
    projectRefs,
    settingsRead,
    composerProject,
    folder,
    applyProjectDefault,
  ]);

  const createChatRun = useLatestCallback(
    async (
      cwd: string,
      composer: ReturnType<typeof composerChatFields>,
      firstMessage: string,
      runId: string,
      at: PressedPlace,
    ) =>
      chatApi.createChat(
        {
          createChatDto: {
            runId,
            ...composer,
            cwd,
            ...(firstMessage.trim()
              ? { firstMessage: firstMessage.slice(0, 4000) }
              : {}),
            // Read at the MOMENT of creation rather than from mount-time state:
            // the value is snapshotted onto the run, and the user may have
            // edited it in Settings since this screen mounted. Caching it would
            // start the chat on instructions the settings screen no longer
            // shows. Omitted when empty so the daemon stores null.
            ...(await currentRunSettings()),
            ...(await chatGitStamp(cwd)),
            ...(await at.fields(cwd)),
          },
        },
        ...at.init(),
      ),
    [chatApi],
  );

  /** What failed in a thread that was not open, a settings change or its first message, by run id: said once that thread opens. */
  const lateFailuresRef = useRef(new Map<string, StripFailure>());
  /** How a settings change of `runId` ended: the strip belongs to the open thread, so another thread's refusal waits for its own. */
  const settleSettingsChange = useLatestCallback(
    (runId: string, source: string, failure: StripFailure | null): void => {
      if (activeRunIdRef.current === runId) {
        setError(failure ?? clearFailureFrom(source));
        return;
      }
      const late = lateFailuresRef.current;
      if (failure !== null) {
        late.set(runId, failure);
      } else if (late.get(runId)?.source === source) {
        late.delete(runId);
      }
    },
    [setError],
  );

  return {
    lateFailuresRef,
    settleSettingsChange,
    rememberConfigDir,
    offeredEffort,
    composerChatFields,
    ensureFolder,
    branchSettled,
    createChatRun,
    chosenProjectGone,
    settleGoneRecipient,
    setDefaultAsk,
    recipientGone,
    projectFolder,
    branchMoveRef,
    chooseConfigDir,
    chooseFolder,
    trackBranchMove,
    pickChatFolder,
    pickFolder,
    pickConfigDir,
  };
}

export type ComposerFolderPart = ReturnType<typeof useComposerFolder>;
