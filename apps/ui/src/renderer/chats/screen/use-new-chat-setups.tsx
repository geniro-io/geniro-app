import { useEffect, useMemo, useState } from 'react';

import type { CliKind, RunConfig } from '../../../shared/contracts';
import { useLatestCallback } from '../../components/use-latest-callback';
import { reportRendererIssue } from '../../debug/report-ui-errors';
import { rewriteSetting } from '../../rewrite-setting';
import { stripFailureOf, stripMessageOf } from '../../strip-failure';
import { withCleanup } from '../../with-cleanup';
import { failedModeReason } from '../approval-mode-select';
import { PROJECT_TARGET, savedAgentIdOf, teamSlugOf } from '../composer-values';
import type { SavedConfigurationActions } from '../new-chat-button';
import {
  type AppliedRunConfig,
  applyRunConfig,
  captureRunConfig,
  type RunConfigDraft,
  upsertRunConfig,
  withSubsetOrder,
} from '../run-config';
import { isSplitLayout } from '../split-pane';
import { targetInProject } from '../target-options';
import {
  brokenRecipientWords,
  type GoneFromPlace,
  goneRecipientWords,
  type NewChatPlace,
  type UnsentMessage,
} from '../unsent-messages';
import type { GitNotice } from '../use-git-info';
import { withEntry } from '../use-remembered-picks';
import type { ChatsScreen } from './chats-screen';
import {
  type ComposerProject,
  FOLDER_PROJECT,
  NEW_CHAT_DRAFT,
} from './chats-shared';
import type { AgentFactsPart } from './use-agent-facts';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerFolderPart } from './use-composer-folder';
import type { ComposerRecipientPart } from './use-composer-recipient';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { UnsentMessagesPart } from './use-unsent-messages';

/** Saved setups and unsent chats, applied to the new chat. */
export function useNewChatSetups({
  screen,
  shell,
  composerDrafts,
  choices,
  place,
  unsentParts,
  openRun,
  recipient,
  agentFacts,
  composerFolder,
  lifecycle,
  vocabulary,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  unsentParts: UnsentMessagesPart;
  openRun: OpenRunPart;
  recipient: ComposerRecipientPart;
  agentFacts: AgentFactsPart;
  composerFolder: ComposerFolderPart;
  lifecycle: ThreadLifecyclePart;
  vocabulary: ThreadVocabularyPart;
}) {
  const { onOpenProject, split } = screen;
  const { projects, projectRefs } = shell;
  const {
    composerText,
    composerMemory,
    setMobileComposeOpen,
    attachmentsRef,
    draftsRef,
    attachments,
    fileAttach,
  } = composerDrafts;
  const {
    composerProject,
    folder,
    target,
    configDir,
    models,
    efforts,
    contextWindows,
    modelParameters,
    approvalMode,
    ownPicks,
    teamSlug,
    savedAgentId,
    runConfigs,
    setRunConfigs,
    editPicks,
    setAgentPicks,
    setRunConfigBranchNotice,
    setComposerProject,
    savedAgents,
    teams,
    setRunConfigPickerOpen,
    setAppliedConfig,
    teamsLoaded,
    setSendFailure,
    sendAttempts,
    setRunConfigPickerMode,
    pendingSends,
    runConfigBranchNotice,
    placing,
    savedAgent,
  } = choices;
  const { setComposerFocusRequests, composerFocusRequests, composerFieldRef } =
    place;
  const {
    leaveNewChat,
    keepUnsent,
    partFromNewChat,
    moveDraft,
    setUnsentMessages,
    refusedHereRef,
  } = unsentParts;
  const { setError, error, listShowsItsFailure } = openRun;
  const {
    projectWorker,
    listedNames,
    defaultDueRef,
    changeTarget,
    changeApprovalMode,
    changeModel,
    changeEffort,
    changeContextWindow,
    unreadableTeams,
    targetTeamGone,
    targetAgentGone,
    brokenRecipient,
  } = recipient;
  const { runConfigEditsRef, composerApprovalCapability } = agentFacts;
  const {
    projectFolder,
    branchMoveRef,
    chooseConfigDir,
    chooseFolder,
    trackBranchMove,
    recipientGone,
    chosenProjectGone,
  } = composerFolder;
  const { newChat } = lifecycle;
  const { git, hasContent } = vocabulary;

  const composerProjectName = projects.find(
    (project) => project.id === composerProject.projectId,
  )?.name;
  const composerWorker = projectWorker(composerProject.projectId);
  const composerDefault =
    composerProjectName === undefined || composerWorker === null
      ? null
      : {
          target: composerWorker,
          label: `${composerProjectName} default`,
          value: composerWorker,
        };

  /** A prompt a configuration could not put into a box holding the user's own text. */
  const [offeredPrompt, setOfferedPrompt] = useState<{
    name: string;
    text: string;
  } | null>(null);
  /**
   * Put a configuration's prompt into the new chat's box, never over the user's
   * own text: that keeps it and offers the prompt instead. An untouched prompt
   * another configuration put there is replaced.
   */
  const placePrompt = useLatestCallback(
    (name: string, prompt: string | null): void => {
      const held = composerText.get();
      if (held === '' || held === composerMemory.inserted()) {
        composerText.set(prompt ?? '');
        composerMemory.keepInserted(prompt);
        setOfferedPrompt(null);
        return;
      }
      setOfferedPrompt(
        prompt === null || prompt === held ? null : { name, text: prompt },
      );
    },
    [composerMemory],
  );
  const takeOfferedPrompt = useLatestCallback((): void => {
    if (offeredPrompt === null) {
      return;
    }
    composerText.set(offeredPrompt.text);
    composerMemory.keepInserted(offeredPrompt.text);
    setOfferedPrompt(null);
    setComposerFocusRequests((count) => count + 1);
  }, [offeredPrompt, composerMemory]);

  const goneProjectName = (id: string | null): string | null =>
    id === null ? null : (listedNames.get(id) ?? null);
  const listedTeamName = (slug: string): string =>
    listedNames.get(`team:${slug}`) ?? slug;
  const listedAgentName = (id: string): string =>
    listedNames.get(`agent:${id}`) ?? id;
  /** The new chat as its page stands. */
  const newChatPlace = useLatestCallback((): NewChatPlace => {
    const { projectId, source } = composerProject;
    const project = projects.find(({ id }) => id === projectId);
    const cwd = folder ?? projectFolder;
    const move = branchMoveRef.current;
    const setup = captureRunConfig({
      name: '',
      target,
      cwd,
      branch:
        (move?.cwd === cwd ? move.branch : null) ??
        (git.info.isRepo ? git.info.branch : null),
      configDir,
      models,
      efforts,
      contextWindows,
      modelParameters,
      approval: approvalMode,
      agentPicks: ownPicks,
      location: placing.picked,
      projectId,
    });
    return {
      setup,
      projectSource: source,
      projectName: project?.name ?? goneProjectName(projectId),
      teamName:
        teamSlug !== null
          ? listedTeamName(teamSlug)
          : savedAgentId === null
            ? null
            : listedAgentName(savedAgentId),
      otherFolder: project !== undefined && project.folder !== cwd,
    };
  }, []);

  /**
   * Put the cursor back where the user types, after a fast action wrote into
   * it. Skipped on mount — `0` is "no action has been pressed", and stealing
   * focus on arrival would scroll the new-chat screen to the composer before
   * the user has looked at anything.
   */
  useEffect(() => {
    if (composerFocusRequests === 0) {
      return;
    }
    const field = composerFieldRef.current;
    if (field === null) {
      return;
    }
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [composerFocusRequests]);

  /**
   * Edits the configurations as they stand in settings.json, drawn at once and
   * put back if the write fails.
   */
  const editRunConfigs = useLatestCallback(
    (edit: (current: readonly RunConfig[]) => RunConfig[]): void => {
      const before = runConfigs;
      const edits = runConfigEditsRef.current;
      edits.started += 1;
      edits.open += 1;
      setRunConfigs(edit(before));
      void rewriteSetting('runConfigs', edit)
        .then(setRunConfigs, () => {
          setRunConfigs(before);
          setError(
            'Could not save that configuration — your other settings are unchanged. Try a shorter name, or remove one you no longer use.',
          );
        })
        .finally(() => {
          edits.open -= 1;
        });
    },
    [setError],
  );

  const saveRunConfig = useLatestCallback(
    (draft: RunConfigDraft, id: string | null): void => {
      editRunConfigs((current) => upsertRunConfig(current, draft, id));
    },
    [editRunConfigs],
  );

  const deleteRunConfig = useLatestCallback(
    (id: string): void => {
      editRunConfigs((current) => current.filter((c) => c.id !== id));
    },
    [editRunConfigs],
  );

  const reorderRunConfigs = useLatestCallback(
    (next: RunConfig[]): void =>
      editRunConfigs((current) => withSubsetOrder(current, next)),
    [editRunConfigs],
  );

  /**
   * The configuration the composer currently describes, so "new" opens on what
   * the user is already looking at rather than on a blank form. Null without a
   * folder: a configuration with no cwd is not one this app can start.
   */
  const captureCurrentRunConfig = useLatestCallback(
    (name: string): RunConfigDraft | null =>
      folder === null
        ? null
        : captureRunConfig({
            name,
            target,
            cwd: folder,
            branch: git.info?.branch ?? null,
            configDir,
            models,
            efforts,
            contextWindows,
            modelParameters,
            approval: approvalMode,
            agentPicks: ownPicks,
            location: placing.picked,
            projectId: composerProject.projectId,
          }),
    [
      placing,
      composerProject,
      folder,
      target,
      git.info,
      configDir,
      models,
      efforts,
      contextWindows,
      modelParameters,
      approvalMode,
    ],
  );

  const rememberModelParameters = useLatestCallback(
    (kind: CliKind, parameters: Record<string, string>): void => {
      editPicks('lastModelParameters', (kept) =>
        withEntry(
          kept,
          kind,
          Object.keys(parameters).length === 0 ? null : parameters,
        ),
      );
    },
    [],
  );

  /**
   * Select an applied configuration's target and every setting it holds. Only a
   * bare CLI carries per-CLI choices: these setters PERSIST and `null` through
   * them DELETES the remembered entry, so a team or an agent writes none.
   */
  const seedComposerTarget = useLatestCallback(
    (seed: AppliedRunConfig): void => {
      defaultDueRef.current = false;
      if (seed.target === PROJECT_TARGET) {
        return;
      }
      changeTarget(seed.target);
      placing.pick(seed.target, seed.location);
      const agentId = savedAgentIdOf(seed.target);
      if (agentId !== null) {
        setAgentPicks({
          id: agentId,
          model: seed.model,
          approval: seed.approval,
        });
      }
      if (!seed.isCli) {
        return;
      }
      chooseConfigDir(seed.agentKind, seed.configDir);
      if (seed.approval !== null) {
        changeApprovalMode(seed.approval);
      }
      changeModel(seed.agentKind, seed.model);
      changeEffort(seed.agentKind, seed.effort);
      changeContextWindow(seed.agentKind, seed.contextWindow);
      // Written WHOLE rather than per parameter: the configuration is the
      // answer for this CLI, so a setting it does not name is one the user
      // deliberately left at the model's default — and merging would leave
      // whatever the composer happened to be carrying from the last chat.
      rememberModelParameters(seed.agentKind, seed.modelParameters);
    },
    [
      placing,
      changeTarget,
      chooseConfigDir,
      changeApprovalMode,
      changeModel,
      changeEffort,
      changeContextWindow,
      rememberModelParameters,
    ],
  );

  /** Take a configuration's folder to its branch, or say why it stays: whether it is there. */
  const switchToConfigBranch = useLatestCallback(
    async (asked: string, cwd: string, branch: string): Promise<boolean> => {
      const tell = (message: string): void =>
        setRunConfigBranchNotice({ cwd, message });
      return withCleanup(
        async () => {
          try {
            const info = await window.geniro.getGitInfo(cwd);
            if (!info.isRepo) {
              tell(
                `${asked} the branch ${branch}, but that folder is not a git repository.`,
              );
              return false;
            }
            if (info.branch === branch) {
              return true;
            }
            const result = await window.geniro.switchBranch(cwd, branch);
            // `?? null`, never a bare read: this crosses the IPC boundary, and a
            // reply without the field would otherwise take the worktree arm and
            // name the folder `undefined` to the user.
            const heldBy = result.worktree ?? null;
            if (result.ok) {
              if (result.error !== null) {
                tell(result.error);
              }
            } else {
              tell(
                // The worktree refusal states the PATH, which the generic wrapping
                // would not: git's own refusal is not something the user can act on
                // without knowing where the branch actually is, and this is the one
                // surface that cannot offer to go there (see `composerNotice`).
                heldBy === null
                  ? `Still on ${info.branch ?? 'a detached HEAD'} — could not switch to ${branch}: ${result.error}`
                  : `${asked} ${branch}, which is checked out in the worktree at ${heldBy} — this folder stays on ${info.branch ?? 'a detached HEAD'}.`,
              );
            }
            return result.ok;
          } catch (err) {
            tell(
              stripFailureOf(err, { action: `switch to ${branch}` }).message,
            );
            return false;
          }
        },
        async () => {
          // Re-read whatever came of it: the chip must show the branch the folder
          // is ACTUALLY on, and one already selected is read for nothing else.
          await git.refresh(cwd);
        },
      );
    },
    [git, setRunConfigBranchNotice],
  );

  /** Point the new chat at a place: its folder, project, agent or team, and branch. */
  const seedNewChat = useLatestCallback(
    (
      applied: AppliedRunConfig,
      project: ComposerProject,
      asked: string,
    ): void => {
      if (applied.cwd !== '') {
        chooseFolder(applied.cwd);
      }
      setComposerProject(project);
      seedComposerTarget(applied);
      if (applied.branch !== null) {
        trackBranchMove(
          applied.cwd,
          applied.branch,
          switchToConfigBranch(asked, applied.cwd, applied.branch),
        );
      }
    },
    [chooseFolder, seedComposerTarget, trackBranchMove, switchToConfigBranch],
  );

  /**
   * Start the new-chat screen from a saved configuration: seed every chip it
   * names, then take the folder to its branch.
   *
   * It SEEDS rather than creating a run, which is the whole distinction from a
   * fast action beside it — a configuration answers "where and with what",
   * leaving the user to write the message, while an action answers "what do I
   * say" and leaves the setup alone. Neither is the other, and folding them
   * together is what deleted this feature once already.
   */
  const applyRunConfigToComposer = useLatestCallback(
    (config: RunConfig): void => {
      const projectId = config.projectId ?? null;
      const own = projectWorker(projectId);
      const stored = applyRunConfig(config, own);
      if (stored === null) {
        setError(
          `“${config.name}” starts ${config.target}, which this version cannot run. Edit the configuration to pick another one.`,
        );
        return;
      }
      const applied = {
        ...stored,
        target:
          targetInProject(
            stored.target,
            projectId,
            { agents: savedAgents.agents, teams },
            own,
          ) ?? stored.target,
      };
      setRunConfigPickerOpen(false);
      setRunConfigBranchNotice(null);
      setError(null);
      // The strip reads `error ?? attachments.error ?? git.error ?? notice`, so
      // a leftover message from an earlier manual branch switch would OUTRANK
      // this apply's own refusal and silently stand in for it.
      git.clearError();
      // Land on the new-chat screen: it is what the feature promises, and the
      // only view that renders both the seeded chips AND the strip the branch
      // notice below reports through. The picker is reachable from the sidebar
      // with a thread open, where applying would otherwise seed a composer off
      // screen and swallow the refusal.
      newChat();
      setMobileComposeOpen(true);

      seedNewChat(
        applied,
        applied.projectId === null
          ? FOLDER_PROJECT
          : { projectId: applied.projectId, source: 'config' },
        `“${config.name}” names`,
      );
      setAppliedConfig(config.id);
      placePrompt(config.name, applied.prompt);
    },
    [newChat, seedNewChat, placePrompt, git, setError],
  );

  /** Start the new chat from a setup picked in a menu or a dialog: in the half a new chat opens in. */
  const startFromSetup = useLatestCallback(
    (config: RunConfig): void => {
      if (split === null || !isSplitLayout(split.state)) {
        applyRunConfigToComposer(config);
        return;
      }
      setRunConfigPickerOpen(false);
      split.split.open({ kind: 'new' }, (surface) =>
        surface.savedSetups().onApply(config),
      );
    },
    [split, applyRunConfigToComposer],
  );

  /** What a kept message was written for and is no longer there. */
  const goneFromPlace = ({ setup }: NewChatPlace): GoneFromPlace => {
    const slug = teamSlugOf(setup.target);
    const agentId = savedAgentIdOf(setup.target);
    return {
      project:
        projectRefs !== null &&
        typeof setup.projectId === 'string' &&
        !projectRefs.some(({ id }) => id === setup.projectId),
      team:
        teamsLoaded &&
        unreadableTeams !== null &&
        slug !== null &&
        !teams.some((library) => library.slug === slug) &&
        !unreadableTeams.some((entry) => entry.slug === slug),
      agent:
        savedAgents.loaded &&
        agentId !== null &&
        !savedAgents.agents.some((entry) => entry.id === agentId) &&
        !savedAgents.unreadable.some((entry) => entry.id === agentId),
    };
  };

  /**
   * Bring a kept message back: the place it was written for first, then its
   * text. What the box holds is set aside the same way.
   */
  const openUnsent = useLatestCallback(
    ({ box, place, reason }: UnsentMessage): void => {
      const applied = applyRunConfig({ ...place.setup, id: box });
      if (applied === null) {
        return;
      }
      leaveNewChat();
      if (composerText.get() !== '' || attachmentsRef.current.length > 0) {
        const aside = newChatPlace();
        keepUnsent({ box: partFromNewChat(), place: aside, reason: null });
      }
      setError(null);
      setSendFailure(null);
      setRunConfigBranchNotice(null);
      git.clearError();
      seedNewChat(
        applied,
        {
          projectId: place.setup.projectId ?? null,
          source: goneFromPlace(place).project ? 'manual' : place.projectSource,
        },
        'This message is for',
      );
      moveDraft(box, NEW_CHAT_DRAFT);
      sendAttempts.handOver(box, NEW_CHAT_DRAFT);
      setUnsentMessages((held) => held.filter((entry) => entry.box !== box));
      if (reason !== null) {
        refusedHereRef.current = { place, reason, shown: null };
      }
      setComposerFocusRequests((n) => n + 1);
    },
    [],
  );
  const deleteUnsent = useLatestCallback(({ box }: UnsentMessage): void => {
    draftsRef.current.delete(box);
    sendAttempts.settle(box);
    setUnsentMessages((held) => held.filter((entry) => entry.box !== box));
  }, []);
  const setupLibrary = useMemo(
    () => ({ agents: savedAgents.agents, teams, projects }),
    [savedAgents.agents, teams, projects],
  );
  const savedConfigurationActions: SavedConfigurationActions = {
    onApply: applyRunConfigToComposer,
    onCreate: () => {
      setRunConfigPickerMode('new');
      setRunConfigPickerOpen(true);
    },
    onManage: () => {
      if (onOpenProject) {
        onOpenProject(composerProject.projectId);
        return;
      }
      setRunConfigPickerMode('list');
      setRunConfigPickerOpen(true);
    },
  };

  // What each composer's error strip shows. The screen-level `error` wins, then
  // the shared attachment reader, then that composer's own git read — and the
  // strip is rendered from exactly this value, so a lone attachment failure
  // cannot be computed into the text of a strip whose visibility never
  // considered it (it was, and stayed invisible).
  /**
   * The strip under the composer: what it says, and how loudly.
   *
   * Layered — screen error, then the shared attachment reader, then this
   * composer's own git read — but carrying a TONE, because the last of the
   * three is not always a failure: a branch switch refused over uncommitted
   * work is the guard doing its job, and it comes with an offer to pull the
   * branch up to date without losing that work.
   */
  const goneRecipient = !recipientGone
    ? null
    : {
        team:
          targetTeamGone && teamSlug !== null
            ? listedTeamName(teamSlug)
            : targetAgentGone && savedAgentId !== null
              ? listedAgentName(savedAgentId)
              : null,
        project: chosenProjectGone
          ? (goneProjectName(composerProject.projectId) ?? 'The project')
          : null,
      };
  /** Why the new chat's Send waits, or null: its team or project was deleted, or its worker does not load. */
  const sendWaitsFor =
    !hasContent || pendingSends.boxes.has(NEW_CHAT_DRAFT)
      ? null
      : goneRecipient !== null
        ? goneRecipientWords(goneRecipient)
        : brokenRecipient !== null
          ? brokenRecipientWords(brokenRecipient)
          : null;
  /** Said before the first message, not after the agent's first command failed; the mode stays as it is. */
  const modeNotice =
    teamSlug !== null
      ? null
      : failedModeReason(
          composerApprovalCapability,
          savedAgent === null
            ? approvalMode
            : (ownPicks?.approval ?? savedAgent.agent.approval ?? null),
        );
  const ownNotice: GitNotice | null =
    sendWaitsFor !== null
      ? {
          message: sendWaitsFor,
          tone: 'warning',
          offerPull: false,
          carryTo: null,
          useFolder: null,
        }
      : error !== null && !listShowsItsFailure
        ? {
            message: stripMessageOf(error).message,
            tone: 'error',
            offerPull: false,
            carryTo: null,
            useFolder: null,
          }
        : (attachments.error ?? fileAttach.error) !== null
          ? {
              message: (attachments.error ?? fileAttach.error)!,
              tone: 'error',
              offerPull: false,
              carryTo: null,
              useFolder: null,
            }
          : (git.notice ??
            (runConfigBranchNotice === null ||
            runConfigBranchNotice.cwd !== folder
              ? null
              : {
                  message: runConfigBranchNotice.message,
                  tone: 'warning',
                  offerPull: false,
                  carryTo: null,
                  // No offer here, deliberately: a configuration names a FOLDER
                  // as well as a branch, so pointing the run at the worktree that
                  // holds the branch would run it somewhere the user's own saved
                  // answer does not name. The sentence still says where it is.
                  useFolder: null,
                }));
  const composerNotice: GitNotice | null =
    ownNotice ??
    (modeNotice === null
      ? null
      : {
          message: modeNotice,
          tone: 'warning',
          offerPull: false,
          carryTo: null,
          useFolder: null,
        });
  /**
   * The worktree the strip is offering, hoisted out of the notice so the click
   * handler closes over a `const` string: TypeScript drops the narrowing of a
   * PROPERTY inside a callback, and the alternative is a `!` on the one value
   * that decides which folder the run uses.
   */
  const noticeUseFolder = composerNotice?.useFolder ?? null;
  const transcriptError = error ?? attachments.error ?? fileAttach.error;
  useEffect(() => {
    if (error === null || typeof error === 'string' || error.detail === null) {
      return;
    }
    reportRendererIssue(`error strip: ${error.message}`, {
      kind: 'error-strip',
      detail: error.detail,
    });
  }, [error]);
  /**
   * Close the strip. Every source is cleared, not just the one on top: they are
   * layered, so clearing only `error` would swap one stale failure for an older
   * one and read as a close button that does not close.
   */
  const dismissError = (): void => {
    setError(null);
    setSendFailure(null);
    attachments.clearError();
    fileAttach.clearError();
    git.clearError();
    setRunConfigBranchNotice(null);
  };

  return {
    ownNotice,
    dismissError,
    transcriptError,
    newChatPlace,
    listedTeamName,
    listedAgentName,
    composerDefault,
    setupLibrary,
    savedConfigurationActions,
    sendWaitsFor,
    startFromSetup,
    goneFromPlace,
    openUnsent,
    deleteUnsent,
    composerNotice,
    offeredPrompt,
    noticeUseFolder,
    takeOfferedPrompt,
    captureCurrentRunConfig,
    saveRunConfig,
    deleteRunConfig,
    reorderRunConfigs,
    setOfferedPrompt,
  };
}

export type NewChatSetupsPart = ReturnType<typeof useNewChatSetups>;
