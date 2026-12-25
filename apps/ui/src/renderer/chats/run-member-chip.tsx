import { useContext, useEffect, useState } from 'react';

import type { AnalysisConfig, CliKind } from '../../shared/contracts';
import { useMemberProfileSources } from '../teams/use-member-profile-sources';
import { targetAgentKind } from './composer-values';
import {
  type MemberCliSettings,
  MemberSettingsContext,
  type MemberSettingsOffer,
  settingsChanged,
} from './run-member-settings';
import { AGENT_BLANK, useSetupModelSettings } from './use-setup-model-settings';
import { WhoChip } from './who-chip';

function configOf(settings: MemberCliSettings): AnalysisConfig {
  return {
    agent: settings.agent,
    configDir: settings.configDir,
    model: settings.model,
    effort: settings.effort,
    contextWindow: null,
    autoCompactPercent: null,
    modelParameters: {},
    approval: null,
  };
}

/**
 * One member of a running team as the composer's who-answers chip: its CLI,
 * model, effort, profile and auto-compact in the same popover a chat's own chip
 * opens, each pick applied for this run only, from the member's next turn. The saved team
 * is not touched. With `trigger`, the popover opens from an icon button.
 */
export function RunMemberChip({
  memberId,
  offer: given,
  look = 'flat',
  oneLine = false,
  openRequest = 0,
  trigger,
  className,
}: {
  memberId: string;
  /** The run's offer; read from `MemberSettingsContext` when absent. */
  offer?: MemberSettingsOffer | null;
  look?: React.ComponentProps<typeof WhoChip>['look'];
  oneLine?: boolean;
  openRequest?: number;
  trigger?: React.ComponentProps<typeof WhoChip>['trigger'];
  className?: string;
}): React.JSX.Element | null {
  const fromContext = useContext(MemberSettingsContext);
  const offer = given === undefined ? fromContext : given;
  const target = offer?.targetOf(memberId) ?? null;
  const profiles = useMemberProfileSources(target !== null);
  const known = target?.profileName ?? null;
  const knownDir =
    target === null || known === null
      ? null
      : (profiles.configProfiles.find(
          (profile) =>
            profile.agent === target.settings.agent && profile.name === known,
        )?.dir ?? null);
  const current: MemberCliSettings | null =
    target === null
      ? null
      : {
          ...target.settings,
          configDir: knownDir ?? target.settings.configDir,
        };
  const currentPercent = target?.autoCompactPercent ?? null;
  const currentKey =
    current === null
      ? null
      : JSON.stringify([
          offer?.runId,
          memberId,
          current,
          currentPercent,
          target?.next ?? null,
        ]);
  const [picked, setPicked] = useState<MemberCliSettings | null>(null);
  const [pickedPercent, setPickedPercent] = useState<{
    percent: number | null;
    saving: boolean;
  } | null>(null);
  useEffect(() => {
    setPicked(null);
    setPickedPercent(null);
  }, [currentKey]);
  const shownPercent =
    pickedPercent === null ? currentPercent : pickedPercent.percent;
  const shown = configOf(
    picked ??
      current ?? {
        agent: 'claude',
        model: null,
        effort: null,
        configDir: null,
      },
  );
  const apply = (patch: Partial<AnalysisConfig>): void => {
    if (offer === null || current === null) {
      return;
    }
    const next = { ...shown, ...patch };
    const settings: MemberCliSettings = {
      agent: next.agent,
      model: next.model,
      effort: next.effort,
      configDir:
        offer.configDirReasonFor(next.agent) === null ? next.configDir : null,
    };
    if (!settingsChanged(picked ?? current, settings)) {
      return;
    }
    setPicked(settings);
    void offer.apply(memberId, settings).then((ok) => {
      if (!ok) {
        setPicked((held) => (held === settings ? null : held));
      }
    });
  };
  const applyPercent = (percent: number | null): void => {
    // A threshold already shown is still sent: another pool slot may hold a different one.
    if (
      offer === null ||
      (pickedPercent?.saving === true && pickedPercent.percent === percent)
    ) {
      return;
    }
    const pick = { percent, saving: true };
    setPickedPercent(pick);
    void offer.applyAutoCompact(memberId, percent).then((ok) => {
      setPickedPercent((held) =>
        held !== pick ? held : ok ? { percent, saving: false } : null,
      );
    });
  };
  const { settings } = useSetupModelSettings({
    agentsApi: offer?.agentsApi ?? null,
    open: target !== null,
    config: shown,
    set: apply,
    approval: 'auto',
    withheld: [],
    sources: {
      recentConfigDirsFor: (agent: CliKind) =>
        profiles.recentConfigDirs[agent] ?? [],
      configProfilesFor: (agent: CliKind) =>
        profiles.configProfiles.filter((profile) => profile.agent === agent),
      configDirReasonFor: (agent: CliKind) =>
        offer?.configDirReasonFor(agent) ?? null,
      approvalCapabilityFor: () => undefined,
    },
    browse: (then) => {
      void profiles
        .browse(shown.agent)
        .then((chosen) => {
          if (chosen !== null) {
            then(chosen);
          }
        })
        .catch(() => undefined);
    },
  });
  if (offer === null || target === null) {
    return null;
  }
  const next = target.next;
  const note =
    next !== null
      ? `Next turn: ${[
          next.profileName ?? next.settings.configDir ?? 'default profile',
          next.settings.agent === shown.agent
            ? (settings.models.find((entry) => entry.id === next.settings.model)
                ?.label ?? next.settings.model)
            : next.settings.model,
          next.settings.effort,
        ]
          .filter((part): part is string => part !== null)
          .join(' · ')}`
      : target.slot === null
        ? undefined
        : `Pool slot ${target.slot.member} of ${target.slot.size}`;
  return (
    <WhoChip
      target={shown.agent}
      teams={[]}
      cliDetections={offer.cliDetections}
      onTargetChange={(next) =>
        apply({ ...AGENT_BLANK, agent: targetAgentKind(next) })
      }
      who={target.name}
      settings={{
        ...settings,
        nextTurnOnly: true,
        onConfigDirChange: (next) => apply({ configDir: next }),
        approvalCapability: undefined,
        windows: [],
        parameters: [],
        autoCompactPercent: shownPercent,
        onAutoCompactChange: applyPercent,
      }}
      look={look}
      oneLine={oneLine}
      {...(note === undefined ? {} : { note })}
      failure={offer.failureOf(memberId)}
      openRequest={openRequest}
      {...(trigger === undefined ? {} : { trigger })}
      className={className}
    />
  );
}
