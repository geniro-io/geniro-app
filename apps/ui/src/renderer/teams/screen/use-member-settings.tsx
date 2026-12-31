import { useMemo } from 'react';

import type { CliKind } from '../../../shared/contracts';
import { agentShortName } from '../../agent-identity';
import type { CliCopy } from '../../components/mcp-section';
import { useLatestCallback } from '../../components/use-latest-callback';
import { describeDaemonError } from '../../daemon-api';
import {
  allowListCapabilityOf,
  copyRequestOf,
  picksApply,
} from '../node-mcp-switches';
import { teamSnapshot } from '../team-doc';
import { configDirCapabilityFrom } from '../use-config-dir-capability';
import { useFreshSessionBases } from '../use-fresh-session-bases';
import {
  type InstructionDraftSource,
  useInstructionSizes,
} from '../use-instruction-sizes';
import { type ConnectionFocus, useMemberFixes } from '../use-member-fixes';
import { useMemberMcpSignIn } from '../use-member-mcp-sign-in';
import { useMemberProfileSources } from '../use-member-profile-sources';
import { accountScope, useMemberRegistryServers } from '../use-node-mcp';
import type { TeamsScreen } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamEditsPart } from './use-team-edits';
import type { TeamFactsPart } from './use-team-facts';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';
import type { TeamSavingPart } from './use-team-saving';

/** What the open member runs on: tools, profiles, fixes, instruction sizes. */
export function useMemberSettings({
  screen,
  teamFile,
  pageState,
  loadingParts,
  savingParts,
  editParts,
  teamFacts,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  savingParts: TeamSavingPart;
  editParts: TeamEditsPart;
  teamFacts: TeamFactsPart;
}) {
  const { client, onOpenSettings, active } = screen;
  const {
    apis,
    capabilities,
    capabilitiesLoading,
    teamStore,
    api,
    activeSlug,
  } = teamFile;
  const { setSelection, section, homeSlug, opened } = pageState;
  const { setError, openGenerationRef } = loadingParts;
  const { teamHealth, setSignInRefresh } = savingParts;
  const { selected, patchMember } = editParts;

  const memberRegistryState = useMemberRegistryServers(
    apis?.mcpRegistry ?? null,
    opened?.projectId ?? null,
    client,
  );

  const projectFolder =
    teamFacts.projects.find(({ id }) => id === opened?.projectId)?.folder ??
    null;
  const mcpSignIn = useMemberMcpSignIn(apis, client, projectFolder);
  const openMember = (
    memberId: string,
    poolMember: number | null = null,
  ): void => {
    setSelection({
      kind: 'member',
      id: memberId,
      ...(poolMember === null ? {} : { backup: { index: poolMember - 2 } }),
    });
  };
  const openConnections = (
    memberId: string,
    focus: ConnectionFocus | null = null,
  ): void => {
    const agent = focus?.problem.agent ?? null;
    setSelection({
      kind: 'member',
      id: memberId,
      mcpOpen: true,
      ...(focus === null
        ? {}
        : {
            mcpFocus: {
              server: focus.server,
              account:
                agent === null
                  ? null
                  : accountScope({
                      agent,
                      configDir: focus.problem.configDir,
                    }),
            },
          }),
    });
  };
  const picksApplyOn = (agent: CliKind): boolean =>
    picksApply(capabilities?.mcpAllowLists, agent);
  const connectorPrefixOf = (agent: CliKind): string | null =>
    allowListCapabilityOf(capabilities?.mcpAllowLists, agent)
      ?.accountConnectorPrefix ?? null;
  const writeMemberCopy = async (
    copy: CliCopy,
    on: boolean | null,
  ): Promise<void> => {
    await apis?.mcpRegistry.setMcpRegistryServerCopy(copyRequestOf(copy, on));
  };
  const memberFixes = useMemberFixes({
    apis,
    client,
    agentLabelOf: (agent) => agentShortName(capabilities?.agents ?? [], agent),
    openMember,
    openAgentSettings: () => onOpenSettings?.('agents'),
    openConnections,
    onFixed: () => {
      teamHealth.reload();
      setSignInRefresh((count) => count + 1);
    },
  });

  const configDirCapability = configDirCapabilityFrom(
    capabilities,
    capabilitiesLoading,
  );

  const profileSources = useMemberProfileSources(active);
  const { recentConfigDirs, configProfiles } = profileSources;

  /** Browse for this member's config directory. */
  const chooseMemberConfigDir = useLatestCallback(async (): Promise<void> => {
    if (!selected) {
      return;
    }
    const { agent, id } = selected;
    const generation = openGenerationRef.current;
    const chosen = await profileSources.browse(agent);
    if (chosen === null || openGenerationRef.current !== generation) {
      return;
    }
    patchMember(id, { configDir: chosen });
  }, [selected, patchMember, profileSources]);

  // What the selected member's every turn carries before its prompt, measured
  // by the daemon from the team as it stands.
  const sizesDraft = useMemo<InstructionDraftSource>(
    () => ({
      get: () => {
        const current = teamStore.get();
        return current === null ? null : teamSnapshot(current);
      },
      subscribe: teamStore.subscribe,
    }),
    [teamStore],
  );
  const instructionSizes = useInstructionSizes(
    api,
    activeSlug ?? '',
    sizesDraft,
    active &&
      (section === 'instructions' ||
        section === 'stats' ||
        section === 'first-read'),
  );
  const freshSessionBases = useFreshSessionBases(
    api,
    homeSlug,
    active && section === 'first-read',
  );

  return {
    memberFixes,
    openMember,
    openConnections,
    configProfiles,
    instructionSizes,
    freshSessionBases,
    memberRegistryState,
    connectorPrefixOf,
    picksApplyOn,
    writeMemberCopy,
    configDirCapability,
    mcpSignIn,
    projectFolder,
    profileSources,
    chooseMemberConfigDir,
    recentConfigDirs,
  };
}

export type MemberSettingsPart = ReturnType<typeof useMemberSettings>;
