import { UsersRound as TeamIcon } from 'lucide-react';
import { useContext } from 'react';

import type { CliDetection, CliKind } from '../../shared/contracts';
import { CLI_KINDS } from '../../shared/contracts';
import {
  agentIconName,
  AgentIdentityContext,
  agentShortName,
} from '../agent-identity';
import { AgentGlyph } from '../components/agent-glyph';
import { Select } from '../components/ui/select';

/**
 * Whether a target picker refuses an agent: a CLI this machine cannot run is
 * shown, disabled, never hidden — and the current target is never refused, since
 * a configuration already on it would otherwise have a picker that cannot display
 * its own value.
 */
export function isTargetRefused(
  cliDetections: readonly CliDetection[] | null,
  kind: CliKind,
  value: string,
): boolean {
  const detected = cliDetections?.find((d) => d.kind === kind);
  return detected !== undefined && !detected.found && kind !== value;
}

/** The teams a target picker can offer, by the two fields it shows. */
export interface TargetTeam {
  slug: string;
  name: string;
  /** Members in the team, when the caller counts them. */
  memberCount?: number;
  /** The team's description, when the caller has it: the preview draws it before the team loads. */
  description?: string | null;
  /** Stages in the team, when the caller counts them. */
  stageCount?: number;
}

/**
 * What a run is pointed at — one of the CLIs on this machine, or a library
 * team to run as a team. Shared by the composer and the editor behind a
 * saved run configuration.
 */
export function TargetSelect({
  value,
  teams,
  cliDetections,
  onChange,
  triggerLabel,
  kindWord = false,
  'aria-label': ariaLabel = 'Agent or team for new runs',
}: {
  value: string;
  teams: readonly TargetTeam[];
  /** Per-CLI detection, or null while the probe has not answered. */
  cliDetections: readonly CliDetection[] | null;
  onChange: (target: string) => void;
  /**
   * What the chip reads when the value names nothing the picker can show.
   *
   * The composer never needs it — a run always points somewhere — but the task
   * board has a genuine UNSET state: a card inherits from its project, and a
   * project may name nothing at all. Without a label a blank chip there reads
   * as a control that failed to load rather than as a choice not yet made.
   */
  triggerLabel?: React.ReactNode;
  /** The closed picker names the kind before the pick: "Agent · claude", "Team · Dev Team". */
  kindWord?: boolean;
  /**
   * Overridden by the run-configuration editor, whose picker is about a saved
   * setup rather than the next run. Not cosmetic: that editor opens as a dialog
   * OVER the composer, so both chips are in the accessibility tree at once and
   * one name would make them indistinguishable — to a screen reader, and to
   * every test that reaches a control by its accessible name.
   */
  'aria-label'?: string;
}): React.JSX.Element {
  const identities = useContext(AgentIdentityContext);
  const label = triggerLabel ?? (kindWord ? kindLabel() : undefined);
  function kindLabel(): string | undefined {
    const team = teams.find((t) => `team:${t.slug}` === value);
    if (team) {
      return `Team · ${team.name}`;
    }
    const agent = CLI_KINDS.find((kind) => kind === value);
    return agent === undefined
      ? undefined
      : `Agent · ${agentShortName(identities, agent)}`;
  }
  return (
    <Select
      variant="ghost"
      value={value}
      {...(label === undefined ? {} : { triggerLabel: label })}
      aria-label={ariaLabel}
      searchPlaceholder="Search agents, teams…"
      groups={[
        {
          label: 'Agents',
          // An agent the machine cannot run is SHOWN and refused, not hidden: a
          // row that quietly vanishes leaves the user hunting for it, while a
          // disabled one with its reason beside it explains itself. The current
          // target is never refused — a configuration already on it would
          // otherwise have a picker that cannot display its own value.
          items: CLI_KINDS.map((kind) => {
            const missing = isTargetRefused(cliDetections, kind, value);
            return {
              // The VALUE stays the wire name. The closed chip reads its label
              // off the matching row, so it names the agent as the menu does.
              value: kind,
              label: agentShortName(identities, kind),
              icon: <AgentGlyph icon={agentIconName(identities, kind)} />,
              // The binary's name stays searchable and on hover: the label no
              // longer says it, and `cursor-agent` is what someone types.
              title: kind,
              ...(missing ? { disabled: true, hint: 'not installed' } : {}),
            };
          }),
        },
        ...(teams.length > 0
          ? [
              {
                label: 'Teams',
                items: teams.map((wf) => ({
                  value: `team:${wf.slug}`,
                  label: wf.name,
                  icon: <TeamIcon />,
                })),
              },
            ]
          : []),
      ]}
      onValueChange={onChange}
    />
  );
}
