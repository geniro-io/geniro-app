import { describe, expect, it } from 'vitest';

import { TeamSchema } from '../teams.types';
import { composeProjectChatInstructions } from './project-chat-instructions';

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
        overlayPath: '/work/overlays/dev/p1.overlay.yaml',
        overlayYaml: null,
      },
      inFolder: true,
    });

    expect(text).toContain('mcpRegistryDisabled');
    expect(text).toContain('global/notes');
  });
});
