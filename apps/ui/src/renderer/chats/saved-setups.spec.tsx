// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RunConfig } from '../../shared/contracts';
import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import type { DaemonApis } from '../daemon-api';
import { blankRunConfigDraft } from './run-config';
import { SavedSetups } from './saved-setups';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const setup = (id: string, over: Partial<RunConfig>): RunConfig => ({
  ...blankRunConfigDraft({ cwd: '/code/shop' }),
  id,
  name: id,
  ...over,
});

it('says on a phone the model a setup picks, else who works in it', async () => {
  const agentsApi = {
    listAgentVocabulary: vi.fn().mockResolvedValue({
      models: [{ id: 'opus', label: 'Opus 5.5', source: 'cli' }],
      efforts: [],
      contextWindows: [],
      modelParameters: [],
    }),
  } as unknown as DaemonApis['agents'];
  const el = render(
    <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
      <SavedSetups
        phone
        configs={[
          setup('Frontend polish', { target: 'claude', model: 'opus' }),
          setup('API bug bash', { target: 'codex' }),
          setup('Release', { target: 'team:dev' }),
        ]}
        library={{
          agents: [],
          teams: [{ slug: 'dev', name: 'Dev Team', memberCount: 4 }],
          projects: [],
        }}
        agentsApi={agentsApi}
        onApply={vi.fn()}
        onManage={vi.fn()}
        onContinueSession={vi.fn()}
      />
    </AgentIdentityContext.Provider>,
  );
  await act(async () => {});

  expect(
    [...el.querySelectorAll('[data-slot="saved-setup-worker"]')].map(
      (worker) => worker.textContent,
    ),
  ).toEqual(['Opus 5.5', 'Codex', 'Dev Team']);
});
