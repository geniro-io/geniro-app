import { describe, expect, it } from 'vitest';

import { TeamChangesSchema, TeamOverlayMemberSchema } from '../teams.types';
import {
  overlayKeysInWords,
  unknownOverlayKeys,
  unknownOverlayKeysOf,
  unknownOverlayKeysRefusal,
} from './overlay-change-keys';

describe('unknownOverlayKeys', () => {
  it('takes every key a project overlay has, nested or dotted', () => {
    expect(
      unknownOverlayKeys(
        'members:\n  reviewer:\n    extraInstructions: Label every smoke PR.\n    settings: { effort: low }',
      ),
    ).toEqual([]);
    expect(
      unknownOverlayKeys(
        'members.reviewer.extraInstructions: Label every smoke PR.',
      ),
    ).toEqual([]);
    expect(
      unknownOverlayKeys('allMembers:\n  claude:\n    effort: high'),
    ).toEqual([]);
  });

  it('names a key the overlay does not have, where it stands', () => {
    expect(
      unknownOverlayKeys(
        'members.reviewer.instructions: In acme-web, label every smoke-test PR.',
      ),
    ).toEqual(['members.reviewer.instructions']);
    expect(
      unknownOverlayKeys('members:\n  reviewer:\n    instructions: x'),
    ).toEqual(['members.reviewer.instructions']);
    expect(unknownOverlayKeys('stages: []\nmodel: sonnet')).toEqual([
      'stages',
      'model',
    ]);
    expect(
      unknownOverlayKeys('allMembers:\n  gemini:\n    effort: high'),
    ).toEqual(['allMembers.gemini']);
    expect(
      unknownOverlayKeys(
        'instructionBlocks:\n  - id: b1\n    text: t\n    owner: lead',
      ),
    ).toEqual(['instructionBlocks.0.owner']);
  });

  it('leaves a change in words, or one YAML cannot read, to the other checks', () => {
    expect(
      unknownOverlayKeys('Give the reviewer the acme smoke-test rule.'),
    ).toEqual([]);
    expect(unknownOverlayKeys('members: [unclosed')).toEqual([]);
  });
});

describe('the refusal for keys an overlay does not hold', () => {
  it('lists what an overlay takes as its schema has it', () => {
    expect(overlayKeysInWords()).toBe(
      'allMembers, instructionBlocks, lead, without, add, blocksOff, members.<id> with forAgent, settings, extraInstructions, pool, mcpDisabled, mcpAllowed, mcpRegistryDisabled and mcpByAccount and blockTexts.<id> with title, text and audience',
    );
    for (const key of [
      ...Object.keys(TeamChangesSchema.shape),
      ...Object.keys(TeamOverlayMemberSchema.shape),
    ]) {
      expect(overlayKeysInWords()).toContain(key);
    }
  });

  it('names what set the keys, and reads an overlay document as save_team_change takes it', () => {
    const paths = unknownOverlayKeysOf({
      members: { reviewer: { instructions: 'x' } },
    });
    expect(paths).toEqual(['members.reviewer.instructions']);
    expect(unknownOverlayKeysRefusal('overlay', paths)).toBe(
      "overlay sets members.reviewer.instructions, which a project overlay does not hold, so it would change nothing — an overlay takes only allMembers, instructionBlocks, lead, without, add, blocksOff, members.<id> with forAgent, settings, extraInstructions, pool, mcpDisabled, mcpAllowed, mcpRegistryDisabled and mcpByAccount and blockTexts.<id> with title, text and audience. Text added to a member's instructions in that project is members.<id>.extraInstructions.",
    );
  });
});
