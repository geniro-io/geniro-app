import { Info } from 'lucide-react';
import { type RefObject, useEffect, useRef } from 'react';

import { useLatestCallback } from '../../components/use-latest-callback';
import { describeDaemonError } from '../../daemon-api';
import { renamedNotice } from '../../knowledge/knowledge-text';
import { withCleanup } from '../../with-cleanup';
import type { TeamDeleteQuestion } from '../team-delete';
import type { TeamMeta } from '../team-doc';
import type { TeamsLater } from './teams-later';
import type { TeamOpenRequest } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';
import type { TeamSavingPart } from './use-team-saving';

/** Leaving, renaming and deleting the open team. */
export function useTeamLeaving({
  teamFile,
  pageState,
  loadingParts,
  savingParts,
  later,
}: {
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  savingParts: TeamSavingPart;
  later: RefObject<TeamsLater>;
}) {
  const { api, library, teamStore, metaBeforeRenameRef, activeSlug } = teamFile;
  const {
    setOpening,
    opening,
    setRenaming,
    setRenameOpen,
    inAppNotice,
    teamDelete,
    setDeleting,
    setLinkedSection,
  } = pageState;
  const {
    backToLibrary,
    setLeavePrompt,
    returningRef,
    startOpening,
    setError,
    readLibrary,
    openTeam,
    listFailed,
    broken,
    refreshList,
    openGenerationRef,
  } = loadingParts;
  const { flushTeam, writeEdits } = savingParts;

  /**
   * Leaving writes first, and leaves only if that write worked; otherwise the
   * builder stays with its error and a dialog offers to leave anyway.
   */
  const leaveToLibrary = useLatestCallback(async (): Promise<boolean> => {
    if (await flushTeam()) {
      backToLibrary();
      return true;
    }
    setLeavePrompt(true);
    return false;
  }, [flushTeam, backToLibrary]);
  const goUp = (): void => {
    returningRef.current = false;
    void leaveToLibrary();
  };
  const goBack = (): void => {
    returningRef.current = true;
    void leaveToLibrary();
  };

  /** Open a team another screen asked for, read against a fresh library. */
  const openRequested = useLatestCallback(
    async ({
      slug,
      section,
      linked = false,
    }: TeamOpenRequest): Promise<void> => {
      if (!api) {
        return;
      }
      const current = startOpening(slug);
      setError(null);
      try {
        const library = await readLibrary(api);
        if (!current()) {
          return;
        }
        if (library.holds(slug)) {
          await openTeam(slug, section);
          setLinkedSection(linked ? (section ?? null) : null);
        } else {
          setOpening(null);
          setError(`“${slug}” is no longer in the team library.`);
        }
      } catch (err) {
        if (current()) {
          setOpening(null);
          listFailed(err);
        }
      }
    },
    [api, openTeam, startOpening, listFailed],
  );

  // A team that would not open opens by itself once its file is repaired.
  const wasBrokenRef = useRef<string | null>(null);
  useEffect(() => {
    const repaired = wasBrokenRef.current;
    wasBrokenRef.current = broken?.slug ?? null;
    if (
      repaired !== null &&
      broken === undefined &&
      opening?.slug === repaired &&
      library.get()?.some((entry) => entry.slug === repaired) === true
    ) {
      void openTeam(repaired);
    }
  }, [broken, opening, library, openTeam]);

  const setMeta = (meta: TeamMeta): void =>
    later.current.editTeam((current) => ({
      ...current,
      name: meta.name,
      description: meta.description,
    }));

  /** Edit team's Save: the new meta goes out with every other pending edit; the dialog closes once it lands. */
  const renameTeam = useLatestCallback(
    async (meta: TeamMeta): Promise<void> => {
      const current = teamStore.get();
      if (current === null) {
        return;
      }
      metaBeforeRenameRef.current ??= {
        name: current.name,
        description: current.description,
      };
      setRenaming(true);
      await withCleanup(
        async () => {
          setMeta(meta);
          if (await writeEdits()) {
            metaBeforeRenameRef.current = null;
            setRenameOpen(false);
          }
        },
        () => {
          setRenaming(false);
        },
      );
    },
    [writeEdits],
  );

  const closeRename = (): void => {
    const before = metaBeforeRenameRef.current;
    metaBeforeRenameRef.current = null;
    if (before !== null) {
      setMeta(before);
    }
    setRenameOpen(false);
  };

  /** Delete one team from the library; true on success. The ONE delete path. */
  const deleteTeam = useLatestCallback(
    async (question: TeamDeleteQuestion): Promise<boolean> => {
      if (!api) {
        return false;
      }
      setError(null);
      try {
        const { knowledgeRenamed } = await api.deleteTeam({
          slug: question.slug,
          memories: question.memoryFate,
          ...(question.memoryFate === 'forget' && question.forgetUpTo !== null
            ? { forgetUpTo: question.forgetUpTo }
            : {}),
          knowledge: question.knowledgeFate,
        });
        await refreshList();
        const renamed = renamedNotice(knowledgeRenamed);
        if (renamed !== null) {
          inAppNotice.show({
            id: 'team-delete-renamed',
            icon: <Info className="size-[14px]" />,
            title: 'Knowledge documents moved',
            detail: renamed,
          });
        }
        return true;
      } catch (err) {
        setError(describeDaemonError(err));
        void refreshList();
        return false;
      }
    },
    [api, refreshList, inAppNotice],
  );

  const confirmDelete = useLatestCallback(async (): Promise<void> => {
    const { question } = teamDelete;
    if (question === null) {
      return;
    }
    const onItsPage = (activeSlug ?? opening?.slug) === question.slug;
    const generation = openGenerationRef.current;
    setDeleting(true);
    await withCleanup(
      async () => {
        if (!(await deleteTeam(question))) {
          return;
        }
        teamDelete.close();
        if (onItsPage && openGenerationRef.current === generation) {
          backToLibrary();
        }
      },
      () => {
        setDeleting(false);
      },
    );
  }, [activeSlug, opening, deleteTeam, backToLibrary]);

  return {
    leaveToLibrary,
    openRequested,
    goBack,
    goUp,
    confirmDelete,
    closeRename,
    renameTeam,
  };
}

export type TeamLeavingPart = ReturnType<typeof useTeamLeaving>;
