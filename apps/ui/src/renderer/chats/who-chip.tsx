import type { VariantProps } from 'class-variance-authority';
import { SlidersHorizontal, UsersRound } from 'lucide-react';
import * as React from 'react';

import type { CliDetection, CliKind } from '../../shared/contracts';
import { CLI_KINDS } from '../../shared/contracts';
import {
  agentIconName,
  AgentIdentityContext,
  agentShortName,
} from '../agent-identity';
import { AgentGlyph } from '../components/agent-glyph';
import { ChipChevron, chipVariants } from '../components/ui/chip';
import { LoadingChip } from '../components/ui/loading-chip';
import type { MenuItem } from '../components/ui/menu';
import { cn } from '../components/ui/utils';
import {
  ComposerPanel,
  type PanelItem,
  type PanelPane,
  type PanelSection,
} from './composer-panel';
import { targetAgentKind } from './composer-values';
import {
  modelSettingsPick,
  modelSettingsRows,
  type ModelSettingsSelectProps,
} from './model-settings-select';
import { isTargetRefused, type TargetTeam } from './target-select';

const TEAM_PREFIX = 'team:';

type ChipLook = NonNullable<VariantProps<typeof chipVariants>['look']>;

/** The axes the first level of the settings pane states, in its order. */
const PRIMARY_AXES = [
  'axis:model:',
  'axis:effort:',
  'axis:approval:',
  'axis:profile:',
];

/** Everything else the model offers — context window, auto-compact, parameters — waits under More settings. */
function toPanelItem(
  row: MenuItem,
  onPick: (value: string) => void,
): PanelItem {
  return {
    key: row.value,
    label: row.label,
    ...(row.icon === undefined ? {} : { icon: row.icon }),
    ...(row.hint === undefined ? {} : { hint: row.hint }),
    ...(row.disabled === undefined ? {} : { disabled: row.disabled }),
    ...(row.title === undefined ? {} : { title: row.title }),
    ...(row.checked === undefined ? {} : { checked: row.checked }),
    ...(row.submenu === undefined
      ? { onSelect: () => onPick(row.value) }
      : { submenu: { groups: row.submenu, onSelect: onPick } }),
  };
}

/**
 * The composer's one "who answers · model" chip and its two-pane menu.
 *
 * Left: the search, the agents (a CLI this machine cannot run is shown, disabled,
 * with its state) and the teams. Right: the chosen agent's settings — Model, Effort,
 * Approval and Profile, and More settings holding the context window, auto-compact
 * and the model's parameters. Every value and every second level is the model
 * settings control's own, so the two never disagree about what a setting offers.
 *
 * A team target shows the team and who gets the first message. In a thread
 * the agent is fixed: the chip shows who answers and the model, and draws no left
 * pane (`onTargetChange` absent).
 */
export function WhoChip({
  target,
  teams = [],
  cliDetections = null,
  onTargetChange,
  firstMessageOf = null,
  settings,
  who,
  model,
  className,
  defaultOpen = false,
  look = 'flat',
  wordsOffOnPhone = false,
}: {
  /** The agent or team a new run goes to; omitted in a thread. */
  target?: string;
  teams?: readonly TargetTeam[];
  /** Per-CLI detection, or null while the probe has not answered. */
  cliDetections?: readonly CliDetection[] | null;
  /** Absent in a thread, where the agent is fixed and no left pane is drawn. */
  onTargetChange?: (target: string) => void;
  /** The member a team's first message goes to, named on the chip and the team's pane. */
  firstMessageOf?: string | null;
  /** The model and its settings. Absent for a team target. */
  settings?: ModelSettingsSelectProps;
  /** The trigger's first word in a thread — the member who answers. */
  who?: string;
  /** The trigger's model in a thread, as its own label. */
  model?: string;
  className?: string;
  /** Opens the panel on first render — for a catalog story that shows the menu. */
  defaultOpen?: boolean;
  /** The chip's sheet shape: the composer's flat chip, or a bordered one where it stands alone in a dialog. */
  look?: ChipLook;
  /** Below `sm`, only the glyph and chevron: a one-line composer keeps its field. */
  wordsOffOnPhone?: boolean;
}): React.JSX.Element {
  const identities = React.useContext(AgentIdentityContext);
  const [open, setOpen] = React.useState(defaultOpen);
  const [query, setQuery] = React.useState('');
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const isTeam = target?.startsWith(TEAM_PREFIX) === true;
  const teamName = isTeam
    ? (teams.find((team) => `${TEAM_PREFIX}${team.slug}` === target)?.name ??
      target)
    : null;
  const agentKind: CliKind | null = isTeam
    ? null
    : target === undefined
      ? (settings?.agentKind ?? null)
      : targetAgentKind(target);

  if (settings?.loading === true && settings.models.length === 0) {
    return (
      <LoadingChip
        noun="models"
        title={`Loading models for ${settings.agentKind}…`}
        visibleText="Loading models…"
        className={className}
      />
    );
  }

  const modelRows = settings === undefined ? [] : modelSettingsRows(settings);
  const modelEntry =
    settings === undefined
      ? undefined
      : settings.models.find((entry) => entry.id === settings.model);
  const firstTo =
    isTeam && firstMessageOf !== null ? `first to ${firstMessageOf}` : null;
  const modelText =
    model ??
    firstTo ??
    (settings === undefined
      ? null
      : settings.model === null
        ? 'default model'
        : (modelEntry?.label ?? settings.model));
  const whoText =
    who ??
    teamName ??
    (agentKind === null ? '' : agentShortName(identities, agentKind));
  const glyph = isTeam ? (
    <UsersRound />
  ) : agentKind === null ? null : (
    <AgentGlyph icon={agentIconName(identities, agentKind)} />
  );

  const q = query.trim().toLowerCase();
  const kindsShown = CLI_KINDS.filter(
    (kind) =>
      q === '' ||
      agentShortName(identities, kind).toLowerCase().includes(q) ||
      kind.includes(q),
  );
  const teamsShown = teams.filter(
    (team) => q === '' || team.name.toLowerCase().includes(q),
  );
  const leftPane: PanelPane | null =
    onTargetChange === undefined || target === undefined
      ? null
      : {
          width: 216,
          search: {
            label: 'Search agents and teams',
            placeholder: 'Search agents, teams…',
            value: query,
            onValueChange: setQuery,
          },
          sections:
            kindsShown.length + teamsShown.length === 0
              ? [{ items: [], note: 'No matches' }]
              : [
                  {
                    label: 'Agents',
                    items: kindsShown.map((kind) => {
                      const detected = cliDetections?.find(
                        (entry) => entry.kind === kind,
                      );
                      const refused = isTargetRefused(
                        cliDetections,
                        kind,
                        target,
                      );
                      const signIn =
                        detected?.found === true && detected.loggedIn === false;
                      return {
                        key: kind,
                        label: agentShortName(identities, kind),
                        icon: (
                          <AgentGlyph icon={agentIconName(identities, kind)} />
                        ),
                        title: kind,
                        checked: kind === target,
                        disabled: refused,
                        ...(refused
                          ? { hint: 'Not installed' }
                          : signIn
                            ? {
                                hint: (
                                  <span className="text-warning">Sign in</span>
                                ),
                              }
                            : {}),
                        onSelect: () => onTargetChange(kind),
                      };
                    }),
                  },
                  {
                    label: 'Teams',
                    items: teamsShown.map((team) => ({
                      key: `${TEAM_PREFIX}${team.slug}`,
                      label: team.name,
                      icon: <UsersRound />,
                      ...(team.memberCount === undefined
                        ? {}
                        : { hint: String(team.memberCount) }),
                      checked: target === `${TEAM_PREFIX}${team.slug}`,
                      onSelect: () =>
                        onTargetChange(`${TEAM_PREFIX}${team.slug}`),
                    })),
                  },
                ],
        };

  const rightSections: PanelSection[] = [];
  if (isTeam) {
    rightSections.push({
      label: teamName ?? undefined,
      note:
        firstMessageOf === null
          ? undefined
          : `The first message goes to ${firstMessageOf}.`,
      items: [],
    });
  } else if (settings !== undefined) {
    const pick = (value: string): void => modelSettingsPick(settings, value);
    const primary = PRIMARY_AXES.map((value) =>
      modelRows.find((row) => row.value === value),
    ).filter((row): row is MenuItem => row !== undefined);
    const more = modelRows.filter((row) => !PRIMARY_AXES.includes(row.value));
    rightSections.push({
      label: whoText,
      items: primary.map((row) => toPanelItem(row, pick)),
    });
    if (more.length > 0) {
      rightSections.push({
        divider: true,
        items: [
          {
            key: 'more-settings',
            label: 'More settings',
            icon: <SlidersHorizontal />,
            submenu: { groups: [{ items: more }], onSelect: pick },
          },
        ],
      });
    }
  }
  const panes: PanelPane[] = [
    ...(leftPane === null ? [] : [leftPane]),
    ...(rightSections.length === 0
      ? []
      : [{ width: 248, sections: rightSections }]),
  ];

  return (
    <span className={cn('relative inline-flex', className)}>
      <button
        ref={triggerRef}
        type="button"
        data-slot="who-chip"
        data-menu-trigger
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Who answers and the model settings"
        title={
          settings?.nextTurnOnly === true
            ? "A change applies from the agent's next message"
            : undefined
        }
        className={cn(
          chipVariants({ interactive: true, look, tone: 'active' }),
        )}
        onClick={() => setOpen((current) => !current)}>
        {glyph}
        <span
          className={cn(
            'min-w-0 truncate',
            wordsOffOnPhone && 'max-sm:hidden',
          )}>
          {whoText}
        </span>
        {modelText === null ? null : (
          <span className={cn('contents', wordsOffOnPhone && 'max-sm:hidden')}>
            <span className="text-hint">·</span>
            <span
              className={cn(
                'min-w-0 truncate',
                model === undefined &&
                  (firstTo !== null || settings?.model === null) &&
                  'text-muted-foreground',
              )}>
              {modelText}
            </span>
          </span>
        )}
        <ChipChevron />
      </button>
      <ComposerPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        label="Who answers and the model settings"
        panes={panes}
      />
    </span>
  );
}
