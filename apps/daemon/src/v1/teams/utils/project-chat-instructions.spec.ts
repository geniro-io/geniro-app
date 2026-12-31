import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import { TeamSchema } from '../teams.types';
import { configDirToken } from './config-dir-redaction';
import { composeProjectChatInstructions } from './project-chat-instructions';
import { changesText } from './team-overlay';

describe('composeProjectChatInstructions', () => {
  it('shows each member’s Geniro registry switches beside its CLI switches', () => {
    const team = TeamSchema.parse({
      name: 'Dev',
      members: [
        {
          id: 'lead',
          name: 'Lead',
          agent: 'claude',
          approval: 'auto',
          role: 'Leads the work.',
          instructions: 'Plan the work.',
          mcpDisabled: ['linear'],
          mcpRegistryDisabled: ['global/notes'],
        },
      ],
      triggers: [{ kind: 'first-message', member: 'lead' }],
      instructionBlocks: [],
    });

    const text = composeProjectChatInstructions({
      project: {
        id: 'p1',
        name: 'Shop',
        folder: '/work/shop',
        description: null,
        blocks: [],
        revision: 1,
      },
      target: {
        kind: 'team',
        slug: 'dev',
        team,
        own: null,
      },
      inFolder: true,
    });

    expect(text).toContain('mcpRegistryDisabled');
    expect(text).toContain('global/notes');
  });

  it('names no profile folder, of the team or of the project’s own one', () => {
    const FOLDER = '/Users/me/.claude-work';
    const mcpByAccount = [
      {
        agent: 'claude' as const,
        configDir: FOLDER,
        mcpDisabled: ['github'],
      },
    ];
    const text = composeProjectChatInstructions({
      project: {
        id: 'p1',
        name: 'Shop',
        folder: '/work/shop',
        description: null,
        blocks: [],
        revision: 1,
      },
      target: {
        kind: 'team',
        slug: 'dev',
        team: teamOf([member('lead', { configDir: FOLDER, mcpByAccount })]),
        own: {
          name: 'Web',
          overlayYaml: changesText({ members: { lead: { mcpByAccount } } }),
        },
      },
      inFolder: true,
    });

    expect(text).not.toContain(FOLDER);
    expect(text.split(configDirToken(FOLDER))).toHaveLength(4);
  });
});
