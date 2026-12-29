// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTINGS,
  type ManagerConfig,
  type Settings,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { managerStartRequest } from './manager-start-request';

function stubSettings(overrides: Partial<Settings>): void {
  window.geniro = createPreloadStub({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, ...overrides }),
  });
}

describe('managerStartRequest', () => {
  beforeEach(() => {
    stubSettings({});
  });

  it('starts the manager on the picked agent, profile, model, effort, window, parameters, approval and auto-compact, with the user’s instructions and language', async () => {
    stubSettings({
      customInstructions: 'Be brief.',
      replyLanguage: 'Russian',
      agentOptions: { claude: { thinking: true } },
    });
    const choice: ManagerConfig = {
      agent: 'codex',
      configDir: '/Users/me/codex-work',
      model: 'gpt-5.4',
      effort: 'high',
      contextWindow: '272k',
      modelParameters: { fast: 'on' },
      savedAgentId: null,
      approval: 'auto',
      autoCompactPercent: 80,
    };

    expect(
      await managerStartRequest({ ...choice, savedAgentId: 'tony' }),
    ).toEqual({
      agentKind: 'codex',
      agentId: 'tony',
      approval: 'auto',
      customInstructions: 'Be brief.',
      replyLanguage: 'Russian',
      agentOptions: { claude: { thinking: true } },
    });
    expect(await managerStartRequest(choice)).toEqual({
      agentKind: 'codex',
      configDir: '/Users/me/codex-work',
      model: 'gpt-5.4',
      effort: 'high',
      contextWindow: '272k',
      modelParameters: { fast: 'on' },
      approval: 'auto',
      autoCompactPercent: 80,
      customInstructions: 'Be brief.',
      replyLanguage: 'Russian',
      agentOptions: { claude: { thinking: true } },
    });
  });

  it('leaves out every setting the choice does not make, so a blank choice starts on its agent alone', async () => {
    const blank: ManagerConfig = {
      agent: 'claude',
      configDir: null,
      model: null,
      effort: null,
      contextWindow: null,
      modelParameters: {},
      savedAgentId: null,
      approval: null,
      autoCompactPercent: null,
    };

    expect(await managerStartRequest(blank)).toEqual({
      agentKind: 'claude',
      agentOptions: {},
    });
  });
});
