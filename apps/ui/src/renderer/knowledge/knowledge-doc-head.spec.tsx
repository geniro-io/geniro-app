// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aKnowledgeDocument } from '../__fixtures__/knowledge';
import { AgentIdentityContext } from '../agent-identity';
import { KnowledgeStanding } from './knowledge-doc-head';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('KnowledgeStanding', () => {
  it('names the agent that last changed the document by its published short name', () => {
    const document = aKnowledgeDocument({
      source: {
        actor: 'agent',
        runId: 'run-1',
        agentKind: 'cursor-agent',
        model: null,
      },
    });
    act(() =>
      root.render(
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <KnowledgeStanding
            document={document}
            changedAt={document.updatedAt}
          />
        </AgentIdentityContext.Provider>,
      ),
    );

    const facts = container.querySelector('[data-slot="knowledge-standing"]');
    expect(facts?.textContent).toContain(' by Cursor');
    expect(facts?.textContent).not.toContain('cursor-agent');
  });
});
