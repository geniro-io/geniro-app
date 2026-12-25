// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aKnowledgeDocument } from '../__fixtures__/knowledge';
import { AgentIdentityContext } from '../agent-identity';
import { KnowledgeFacts } from './knowledge-document-view';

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

describe('KnowledgeFacts', () => {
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
          <KnowledgeFacts document={document} changedAt={document.updatedAt} />
        </AgentIdentityContext.Provider>,
      ),
    );

    const facts = container.querySelector('[data-slot="knowledge-facts"]');
    expect(facts?.textContent).toContain(' by Cursor');
    expect(facts?.textContent).not.toContain('cursor-agent');
  });

  it('gives the small copy button of the handle a press box as wide as it is tall on a phone', () => {
    const document = aKnowledgeDocument();
    act(() =>
      root.render(
        <KnowledgeFacts document={document} changedAt={document.updatedAt} />,
      ),
    );
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Details')!
        .click(),
    );

    const copy = container.querySelector('[aria-label="Copy reference"]')!;
    expect(copy.className.split(/\s+/)).toContain('max-sm:after:min-w-touch');
  });
});
