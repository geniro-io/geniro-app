import { describe, expect, it } from 'vitest';

import { validateStageFields } from '../teams/stage-validate';
import { validateTeam } from '../teams/team-validate';
import { starterTeam } from './first-launch';

describe('the example team', () => {
  const team = starterTeam('codex');
  const stages = team.stages ?? [];
  const memberName = (id: string): string | undefined =>
    team.members.find((member) => member.id === id)?.name;

  it('walks Plan, Build, Review and Ship with no way around a stage, each with the agent who does it', () => {
    const titleOf = (id: string): string | undefined =>
      stages.find((stage) => stage.id === id)?.title;

    expect(
      stages.map((stage) => [
        stage.title,
        (stage.responsible ?? []).map(memberName),
        (stage.next ?? []).map(titleOf),
      ]),
    ).toEqual([
      ['Plan', ['Planner'], ['Build']],
      ['Build', ['Builder'], ['Review']],
      ['Review', ['Reviewer'], ['Ship']],
      ['Ship', ['Builder'], []],
    ]);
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
