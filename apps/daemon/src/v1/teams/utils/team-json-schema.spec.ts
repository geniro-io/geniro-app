import { describe, expect, it } from 'vitest';

import {
  ApprovalModeSchema,
  BasedTeamDefinitionSchema,
  InstructionBlockSchema,
  OwnTeamDefinitionSchema,
  TEAM_AGENT_KINDS,
  TeamAgentPoolMemberSchema,
  TeamMemberRefSchema,
  TeamStageSchema,
} from '../teams.types';
import { teamJsonSchema } from './team-json-schema';

interface JsonObjectSchema {
  properties: Record<string, unknown>;
  required?: string[];
}

const SCHEMA = JSON.parse(teamJsonSchema()) as {
  anyOf: { $ref: string }[];
  $defs: Record<string, JsonObjectSchema & { enum?: string[] }>;
};

describe('teamJsonSchema', () => {
  // The reason the file is generated rather than written: every field the
  // validator knows is in it, including ones added after this spec.
  it.each([
    ['OwnTeamDefinition', OwnTeamDefinitionSchema],
    ['BasedTeamDefinition', BasedTeamDefinitionSchema],
    ['TeamMemberRef', TeamMemberRefSchema],
    ['InstructionBlock', InstructionBlockSchema],
    ['TeamAgentPoolMember', TeamAgentPoolMemberSchema],
    ['TeamStage', TeamStageSchema],
  ])('describes every field of %s', (id, schema) => {
    expect(Object.keys(SCHEMA.$defs[id]!.properties).sort()).toEqual(
      Object.keys(schema.shape).sort(),
    );
  });

  it('takes a team of its own or one based on another', () => {
    expect(SCHEMA.anyOf.map(({ $ref }) => $ref)).toEqual([
      '#/$defs/OwnTeamDefinition',
      '#/$defs/BasedTeamDefinition',
    ]);
  });

  it('bounds mcpRegistryDisabled as a list of at most 500 ids', () => {
    for (const id of ['TeamOverlayMember', 'TeamAgentPoolMember']) {
      expect(SCHEMA.$defs[id]!.properties.mcpRegistryDisabled).toMatchObject({
        type: 'array',
        maxItems: 500,
      });
    }
  });

  it('carries every value of the enums the validator accepts', () => {
    expect(SCHEMA.$defs.AgentKind!.enum).toEqual([...TEAM_AGENT_KINDS]);
    expect(SCHEMA.$defs.ApprovalMode!.enum).toEqual(ApprovalModeSchema.options);
  });

  it('requires what every team file must name', () => {
    expect(SCHEMA.$defs.OwnTeamDefinition!.required).toEqual(
      expect.arrayContaining(['name', 'lead', 'members']),
    );
    expect(SCHEMA.$defs.TeamMemberRef!.required).toEqual(
      expect.arrayContaining(['id', 'uses']),
    );
  });
});
