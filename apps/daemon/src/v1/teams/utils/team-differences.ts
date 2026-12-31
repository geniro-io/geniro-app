import {
  type Team,
  TEAM_AGENT_KINDS,
  type TeamChanges,
  type TeamDifferences,
  type TeamMember,
} from '../teams.types';
import { triggerMemberOf } from './team-roster';
import { sameJson } from './team-split';

const OTHER_SETTINGS = [
  'effort',
  'contextWindow',
  'modelParameters',
  'autoCompactPercent',
  'approval',
  'mcpDisabled',
  'mcpRegistryDisabled',
  'mcpAllowed',
  'mcpByAccount',
  'instructions',
] as const satisfies readonly (keyof TeamMember)[];

/** What `team` runs differently from the `base` it follows; a value set to what it is below anyway is no difference. */
export function teamDifferencesOf(
  base: Team,
  team: Team,
  changes: TeamChanges,
): TeamDifferences {
  const pairs = team.members.flatMap((own) => {
    const below = base.members.find(({ id }) => id === own.id);
    return below === undefined ? [] : [{ own, below }];
  });
  const moved = pairs.filter(({ own, below }) => own.agent !== below.agent);
  const stayed = pairs.filter(({ own, below }) => own.agent === below.agent);
  const pools = pairs
    .filter(({ own, below }) => !sameJson(own.pool ?? [], below.pool ?? []))
    .map(({ own }) => own.pool?.length ?? 0);
  const lead = triggerMemberOf(team);
  const off = new Set(changes.blocksOff ?? []);
  const texts = changes.blockTexts ?? {};
  return {
    accounts: new Set(
      stayed
        .filter(
          ({ own, below }) =>
            (own.configDir ?? null) !== (below.configDir ?? null),
        )
        .map(({ own }) => own.configDir ?? null),
    ).size,
    apps: TEAM_AGENT_KINDS.flatMap((kind) => {
      const count = moved.filter(({ own }) => own.agent === kind).length;
      return count === 0 ? [] : [{ kind, count }];
    }),
    models: stayed.filter(
      ({ own, below }) => (own.model ?? null) !== (below.model ?? null),
    ).length,
    backups:
      pools.length === 0
        ? null
        : { fewest: Math.min(...pools), most: Math.max(...pools) },
    otherwise: pairs.filter(({ own, below }) =>
      OTHER_SETTINGS.some((field) => !sameJson(own[field], below[field])),
    ).length,
    added: team.members
      .filter(({ id }) => !base.members.some((member) => member.id === id))
      .map(({ name }) => name),
    leftOut: base.members
      .filter(({ id }) => !team.members.some((member) => member.id === id))
      .map(({ name }) => name),
    lead:
      lead === null || lead.id === triggerMemberOf(base)?.id ? null : lead.name,
    instructions:
      (changes.instructionBlocks?.length ?? 0) +
      Object.keys(texts).filter(
        (id) => !base.instructionBlocks.some((block) => block.id === id),
      ).length +
      base.instructionBlocks.filter(({ id, ...block }) => {
        const own = texts[id];
        return off.has(id) || (own !== undefined && !sameJson(own, block));
      }).length,
  };
}
