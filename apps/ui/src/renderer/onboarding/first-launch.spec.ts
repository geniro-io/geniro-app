import { describe, expect, it } from 'vitest';

import { validateStageFields } from '../teams/stage-validate';
import { validateTeam } from '../teams/team-validate';
import { starterTeam } from './first-launch';

describe('the example team', () => {
  const team = starterTeam('codex');
  const stages = team.stages ?? [];
  const memberName = (id: string): string | undefined =>
    team.members.find((member) => member.id === id)?.name;

  it('walks Plan, Build, Review and Ship in that order, each with the agent who does it', () => {
    const later = new Set(stages.flatMap((stage) => stage.next ?? []));
    const walk = [];
    for (
      let stage = stages.find(({ id }) => !later.has(id));
      stage !== undefined && walk.length <= stages.length;
      stage = stages.find(({ id }) => id === stage?.next?.[0])
    ) {
      walk.push(stage);
    }

    expect(
      walk.map((stage) => [
        stage.title,
        (stage.responsible ?? []).map(memberName),
      ]),
    ).toEqual([
      ['Plan', ['Planner']],
      ['Build', ['Builder']],
      ['Review', ['Reviewer']],
      ['Ship', ['Builder']],
    ]);
    expect(walk).toHaveLength(stages.length);
  });

  it('says what to do and when each stage is done, with nothing the editor refuses or warns of', () => {
    expect(stages.map((stage) => Boolean(stage.howToWork?.trim()))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(validateStageFields(team.stages)).toEqual([]);
    expect(validateTeam(team)).toEqual({ errors: [], warnings: [] });
  });
});
