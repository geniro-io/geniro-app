import { useEffect, useRef } from 'react';

import { useLatestCallback } from '../../components/use-latest-callback';
import { describeDaemonError } from '../../daemon-api';
import { starterTeam } from '../../onboarding/first-launch';
import { withCleanup } from '../../with-cleanup';
import type { FirstTeamWay } from '../first-team-dialog';
import { teamFromMeta } from '../team-doc';
import type { TeamSection } from '../team-page';
import { announceTeamsChanged } from '../team-write-signals';
import type { TeamsScreen } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamChatsPart } from './use-team-chats';
import type { TeamFitPart } from './use-team-fit';
import type { TeamLeavingPart } from './use-team-leaving';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';
import type { TeamSavingPart } from './use-team-saving';

const NOT_SAVED_FIRST = 'The team’s latest edits could not be saved first.';

/** Writes the team's latest edits, or throws: what follows reads the file. */
async function savedFirst(flushTeam: () => Promise<boolean>): Promise<void> {
  if (!(await flushTeam())) {
    throw new Error(NOT_SAVED_FIRST);
  }
}

/** New, imported, copied and moved teams. */
export function useTeamLibraryActions({
  screen,
  teamFile,
  pageState,
  loadingParts,
  savingParts,
  leavingParts,
  chatParts,
  fitParts,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  savingParts: TeamSavingPart;
  leavingParts: TeamLeavingPart;
  chatParts: TeamChatsPart;
  fitParts: TeamFitPart;
}) {
  const {
    firstLaunch,
    active,
    onFirstLaunchHandled,
    openRequest,
    onOpenRequestHandled,
  } = screen;
  const { api, started, activeSlug } = teamFile;
  const {
    setImporting,
    setExporting,
    setBasing,
    setBasedDialog,
    setSection,
    setIndependentAsked,
    basedOn,
    setVersionsOpen,
    setAnalyzeOpen,
    setAnalysisChoice,
    opening,
  } = pageState;
  const {
    setError,
    launchClaimedRef,
    setFirstTeam,
    setFirstTeamMade,
    firstTeam,
    firstTeamMade,
    refreshList,
    openTeam,
    openClaimedRef,
    returningRef,
    openAfterLeaveRef,
    setLeavePrompt,
  } = loadingParts;
  const { flushTeam } = savingParts;
  const { leaveToLibrary, openRequested } = leavingParts;
  const { startBuilderChat, openAnalysis } = chatParts;
  const { offerFit } = fitParts;

  const importTeam = useLatestCallback(async (): Promise<void> => {
    if (!api) {
      return;
    }
    setError(null);
    try {
      const path = await window.geniro.pickTeamImport();
      if (!path) {
        return;
      }
      setImporting(path);
    } catch (err) {
      setError(describeDaemonError(err));
    }
  }, [api]);

  useEffect(() => {
    if (
      !firstLaunch ||
      !active ||
      !api ||
      launchClaimedRef.current === firstLaunch
    ) {
      return;
    }
    launchClaimedRef.current = firstLaunch;
    setFirstTeam(firstLaunch);
    if (started || opening !== null) {
      // The window stands over the library, which an open team hides.
      returningRef.current = false;
      void leaveToLibrary();
    }
  }, [firstLaunch, active, api, started, opening, leaveToLibrary]);

  const closeFirstTeam = useLatestCallback((): void => {
    setFirstTeam(null);
    setFirstTeamMade(null);
    onFirstLaunchHandled?.();
  }, [onFirstLaunchHandled]);

  const startFirstTeam = useLatestCallback(
    async (way: FirstTeamWay, brief: string): Promise<void> => {
      if (firstTeam === null) {
        return;
      }
      if (!api) {
        throw new Error('Geniro is not connected.');
      }
      const { agent } = firstTeam;
      if (way === 'import') {
        closeFirstTeam();
        await importTeam();
        return;
      }
      let slug = firstTeamMade;
      if (slug === null) {
        try {
          const saved = await api.createTeam({
            createTeamDto: {
              team:
                way === 'example'
                  ? starterTeam(agent)
                  : teamFromMeta(
                      {
                        name: 'My first team',
                        ...(brief ? { description: brief } : {}),
                      },
                      agent,
                    ),
            },
          });
          slug = saved.slug;
        } catch (err) {
          throw new Error(describeDaemonError(err), { cause: err });
        }
      }
      if (way === 'ai') {
        try {
          await startBuilderChat(slug, agent, brief);
        } catch (err) {
          setFirstTeamMade(slug);
          void refreshList();
          throw new Error(
            `The team is ready, but its chat did not open. ${describeDaemonError(err)}`,
            { cause: err },
          );
        }
      }
      closeFirstTeam();
      await refreshList();
      await openTeam(slug);
      if (way === 'example') {
        offerFit({ slug, name: starterTeam(agent).name, agent });
      }
    },
    [
      firstTeam,
      firstTeamMade,
      api,
      closeFirstTeam,
      importTeam,
      refreshList,
      openTeam,
      startBuilderChat,
      offerFit,
    ],
  );

  useEffect(() => {
    if (openRequest === null) {
      openClaimedRef.current = null;
      return;
    }
    if (!active || !api || openClaimedRef.current === openRequest) {
      return;
    }
    openClaimedRef.current = openRequest;
    void (async () => {
      await withCleanup(
        async () => {
          // An open team is left the way Back leaves it; when that cannot write
          // it, the request waits on the leave dialog's answer.
          returningRef.current = false;
          if (started && !(await leaveToLibrary())) {
            openAfterLeaveRef.current = openRequest;
            return;
          }
          await openRequested(openRequest);
        },
        () => {
          onOpenRequestHandled?.();
        },
      );
    })();
  }, [
    openRequest,
    active,
    api,
    started,
    leaveToLibrary,
    openRequested,
    onOpenRequestHandled,
  ]);

  /** The file holds what is saved, so what is typed goes out first. */
  const exportTeam = useLatestCallback(async (): Promise<void> => {
    setError(null);
    if (await flushTeam()) {
      setExporting(true);
    }
  }, [flushTeam]);

  const createBased = useLatestCallback(
    async (name: string, projectId: string | null): Promise<void> => {
      if (!api || activeSlug === null) {
        return;
      }
      setBasing(true);
      setError(null);
      try {
        await savedFirst(flushTeam);
        const made = await api.createBasedTeam({
          slug: activeSlug,
          createBasedTeamDto: { name, projectId },
        });
        announceTeamsChanged();
        setBasedDialog(false);
        setSection(null);
        await openTeam(made.slug);
      } catch (err) {
        setError(describeDaemonError(err));
      }

      setBasing(false);
    },
    [api, activeSlug, flushTeam, openTeam],
  );

  const makeIndependent = useLatestCallback(async (): Promise<void> => {
    if (!api || activeSlug === null) {
      return;
    }
    setBasing(true);
    setError(null);
    try {
      await savedFirst(flushTeam);
      await api.makeTeamIndependent({ slug: activeSlug });
      announceTeamsChanged();
      setIndependentAsked(false);
      await openTeam(activeSlug);
    } catch (err) {
      setError(describeDaemonError(err));
    }

    setBasing(false);
  }, [api, activeSlug, flushTeam, openTeam]);

  /** Moves the team to one project, or out of it. */
  const moveTeam = useLatestCallback(
    async (projectId: string | null): Promise<void> => {
      if (!api || activeSlug === null) {
        return;
      }
      setError(null);
      try {
        await savedFirst(flushTeam);
        await api.placeTeam({
          slug: activeSlug,
          placeTeamDto: { projectId },
        });
        announceTeamsChanged();
        await openTeam(activeSlug);
      } catch (err) {
        setError(describeDaemonError(err));
      }
    },
    [api, activeSlug, flushTeam, openTeam],
  );

  /** Leaves the open team as Back does, and opens another. */
  const goToTeam = useLatestCallback(
    async (slug: string, at: TeamSection | null = null): Promise<void> => {
      if (!(await flushTeam())) {
        openAfterLeaveRef.current = { slug, section: at };
        setLeavePrompt(true);
        return;
      }
      await openTeam(slug, at);
    },
    [flushTeam, openTeam],
  );

  /** What was asked for on a based team's page and stands on its base's. */
  const askedOfBaseRef = useRef<{
    slug: string;
    what: 'versions' | 'analyze';
  } | null>(null);
  const openOwnOrBase = useLatestCallback(
    (what: 'versions' | 'analyze'): void => {
      if (basedOn !== null) {
        askedOfBaseRef.current = { slug: basedOn, what };
        void goToTeam(basedOn, what === 'analyze' ? 'improvements' : null);
      } else if (what === 'versions') {
        setVersionsOpen(true);
      } else {
        void openAnalysis();
      }
    },
    [basedOn, goToTeam, openAnalysis],
  );
  // An analysis belongs to the team it was opened on.
  useEffect(() => {
    setAnalyzeOpen(false);
    setAnalysisChoice(null);
    const asked = askedOfBaseRef.current;
    askedOfBaseRef.current = null;
    if (asked !== null && asked.slug === activeSlug) {
      openOwnOrBase(asked.what);
    }
  }, [activeSlug, openOwnOrBase]);

  return {
    goToTeam,
    openOwnOrBase,
    exportTeam,
    moveTeam,
    importTeam,
    startFirstTeam,
    closeFirstTeam,
    createBased,
    makeIndependent,
  };
}

export type TeamLibraryActionsPart = ReturnType<typeof useTeamLibraryActions>;
