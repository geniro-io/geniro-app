import { describe, expect, it } from 'vitest';

import {
  HOST_PLUGIN_TOOL,
  HOST_READ_SETTINGS_TOOL,
  HOST_RESOURCE_CARD_TOOLS,
  HOST_SAVE_MCP_SERVER_TOOL,
  HOST_SAVE_PROJECT_TOOL,
  HOST_THREAD_QUESTION_CARD,
  type HostResourceCard,
} from '../chat.types';
import {
  cardWaitsForMac,
  hostResourceResultText,
  isHostResourceCall,
  readHostResourceCard,
  resourceCardKey,
  resourceVerdict,
} from './host-resource-card';

const SERVER = 'geniro-75a31aea';

const CARD: HostResourceCard = {
  toolName: HOST_SAVE_PROJECT_TOOL,
  plan: { create: { name: 'Atlas', folder: '/tmp/atlas' } },
  input: {
    resource: 'project',
    action: 'create',
    name: 'Atlas',
    summary: 'Create project Atlas',
    primary: 'Create project',
    rows: [{ label: 'Folder', value: '/tmp/atlas' }],
  },
};

describe('isHostResourceCall', () => {
  it.each([...HOST_RESOURCE_CARD_TOOLS, HOST_READ_SETTINGS_TOOL])(
    "approves %s on geniro's own server",
    (tool) => {
      expect(isHostResourceCall(SERVER, `mcp__${SERVER}__${tool}`)).toBe(true);
    },
  );

  it('approves nothing when the turn was granted no geniro server', () => {
    expect(isHostResourceCall(null, `mcp__${SERVER}__save_project`)).toBe(
      false,
    );
  });

  it('leaves another geniro tool to its own predicate', () => {
    expect(
      isHostResourceCall(SERVER, `mcp__${SERVER}__${HOST_PLUGIN_TOOL}`),
    ).toBe(false);
  });
});

describe('readHostResourceCard', () => {
  it('reads back a stored card', () => {
    expect(readHostResourceCard(JSON.parse(JSON.stringify(CARD)))).toEqual(
      CARD,
    );
  });

  it.each([
    [
      'a tool that parks no card',
      { ...CARD, toolName: HOST_READ_SETTINGS_TOOL },
    ],
    ['no plan', { ...CARD, plan: null }],
    [
      'an input with no primary',
      { ...CARD, input: { ...CARD.input, primary: 1 } },
    ],
    ['not an object', 'save_project'],
  ])('refuses %s', (_case, value) => {
    expect(readHostResourceCard(value)).toBeNull();
  });
});

describe('resourceCardKey', () => {
  it('keys on the tool and the plan, so another plan is another card', () => {
    expect(resourceCardKey(CARD)).toBe(resourceCardKey({ ...CARD }));
    expect(resourceCardKey(CARD)).not.toBe(
      resourceCardKey({ ...CARD, plan: { create: { name: 'Borealis' } } }),
    );
  });
});

describe('resourceVerdict', () => {
  it('records a saved card with its note', () => {
    expect(resourceVerdict({ status: 'saved', note: 'board key ATL' })).toEqual(
      { outcome: 'saved', answer: 'board key ATL' },
    );
  });

  it('records why a pressed card was not saved', () => {
    expect(
      resourceVerdict({ status: 'not-saved', reason: 'the project changed' }),
    ).toEqual({ outcome: 'not-saved', answer: 'the project changed' });
  });

  it('records nothing for a declined card', () => {
    expect(resourceVerdict({ status: 'declined' })).toEqual({});
  });

  it('records a pressed card nobody confirmed as not confirmed, with why', () => {
    expect(
      resourceVerdict({
        status: 'unavailable',
        reason: 'the app did not confirm the change',
        unconfirmed: true,
      }),
    ).toEqual({
      outcome: 'not-confirmed',
      answer: 'the app did not confirm the change',
    });
  });
});

describe('hostResourceResultText', () => {
  it('names the press and the new id', () => {
    const text = hostResourceResultText({ status: 'saved', id: 'p-1' }, CARD);

    expect(text).toContain('Create project');
    expect(text).toContain('id: p-1');
  });

  it('tells a deferred card to end the turn', () => {
    expect(hostResourceResultText({ status: 'posted' }, CARD)).toContain(
      'END YOUR TURN',
    );
  });

  it('says nothing changed on a decline', () => {
    expect(hostResourceResultText({ status: 'declined' }, CARD)).toContain(
      'Nothing changed',
    );
  });
});

describe('hostResourceResultText — a card that wrote nothing', () => {
  it.each([
    ['declined', { status: 'declined' } as const],
    [
      'not-saved',
      { status: 'not-saved', reason: 'the project changed' } as const,
    ],
  ])(
    'tells the agent nothing was written after a %s card',
    (_name, outcome) => {
      expect(hostResourceResultText(outcome, CARD)).toContain(
        'Nothing was written: read the resource again before describing its values, and raise another card only when the user asks for one.',
      );
    },
  );

  it('never says nothing was written of a change nobody confirmed', () => {
    const text = hostResourceResultText(
      {
        status: 'unavailable',
        reason:
          'the app did not confirm the change, so it may have been applied',
        unconfirmed: true,
      },
      CARD,
    );

    expect(text).toBe(
      'Not confirmed: the app did not confirm the change, so it may have been applied.',
    );
  });
});

describe('cardWaitsForMac', () => {
  it('waits for the Mac on a resource card that is macOnly', () => {
    expect(cardWaitsForMac(HOST_SAVE_MCP_SERVER_TOOL, { macOnly: true })).toBe(
      true,
    );
  });

  it('does not wait for a resource card that is not macOnly', () => {
    expect(cardWaitsForMac(HOST_SAVE_MCP_SERVER_TOOL, { macOnly: false })).toBe(
      false,
    );
    expect(cardWaitsForMac(HOST_SAVE_MCP_SERVER_TOOL, {})).toBe(false);
  });

  it('does not wait for a tool that is no resource card, even with macOnly', () => {
    expect(cardWaitsForMac(HOST_READ_SETTINGS_TOOL, { macOnly: true })).toBe(
      false,
    );
  });

  it('follows a question relay to the card it carries', () => {
    expect(
      cardWaitsForMac(HOST_THREAD_QUESTION_CARD, {
        toolName: HOST_SAVE_MCP_SERVER_TOOL,
        input: { macOnly: true },
      }),
    ).toBe(true);
    expect(
      cardWaitsForMac(HOST_THREAD_QUESTION_CARD, {
        toolName: HOST_SAVE_MCP_SERVER_TOOL,
        input: { macOnly: false },
      }),
    ).toBe(false);
  });

  it('waits for nothing when the input is not an object', () => {
    expect(cardWaitsForMac(HOST_SAVE_MCP_SERVER_TOOL, null)).toBe(false);
  });
});
