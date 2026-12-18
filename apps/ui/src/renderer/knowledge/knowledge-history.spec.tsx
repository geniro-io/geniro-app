// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import {
  aKnowledgeDocument,
  aKnowledgeRevision,
} from '../__fixtures__/knowledge';
import { mountRoots } from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import type { DaemonApis } from '../daemon-api';
import { KnowledgeHistory } from './knowledge-history';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

async function showVersion(
  version: ReturnType<typeof aKnowledgeRevision>,
): Promise<HTMLDivElement> {
  const apis = {
    knowledge: {
      readKnowledgeRevision: vi.fn().mockResolvedValue(version),
    },
  } as unknown as DaemonApis;
  const { document: _document, ...head } = version;
  ({ root, container } = openRoot());
  await act(async () => {
    root!.render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <KnowledgeHistory
          apis={apis}
          document={aKnowledgeDocument()}
          revisions={[head]}
          onRestore={async () => undefined}
        />
      </AgentIdentityContext.Provider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
  return container;
}

describe('KnowledgeHistory', () => {
  it('says there is no diff when the version before is still kept', async () => {
    const el = await showVersion(
      aKnowledgeRevision({
        status: 'applied',
        rev: 6,
        diff: '',
        baseKept: true,
      }),
    );

    expect(el.textContent).toContain(
      'There is no line-by-line diff for this version.',
    );
    expect(el.textContent).not.toContain('no longer kept');
  });

  it('says the version before is no longer kept once it was dropped', async () => {
    const el = await showVersion(
      aKnowledgeRevision({
        status: 'applied',
        rev: 6,
        diff: '',
        baseKept: false,
      }),
    );

    expect(el.textContent).toContain(
      'The version before this one is no longer kept.',
    );
    expect(el.textContent).not.toContain('no line-by-line diff');
  });

  it('names an agent write the user approved, and draws no figures for a version with no change', async () => {
    const el = await showVersion(
      aKnowledgeRevision({
        status: 'applied',
        rev: 6,
        diff: '',
        decidedAt: '2026-11-03T10:00:00.000Z',
      }),
    );

    expect(el.textContent).toContain('Approved by you · from Claude');
    expect(el.querySelector('[data-slot="diff-figures"]')).toBeNull();
  });
});
