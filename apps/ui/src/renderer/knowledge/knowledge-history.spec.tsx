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
      readKnowledgeRevisionFigures: vi.fn().mockResolvedValue({
        figures: [{ revisionId: version.id, added: 0, removed: 0 }],
      }),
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
          onRestoreDocument={() => undefined}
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
  it('reads the text of the picked version alone, each once, and draws every version’s figures without it', async () => {
    const versions = [3, 2, 1].map((rev) =>
      aKnowledgeRevision({
        id: `rev-${rev}`,
        status: 'applied',
        rev,
        baseRev: rev - 1,
      }),
    );
    const readKnowledgeRevision = vi.fn(
      async ({ revisionId }: { revisionId: string }) =>
        versions.find(({ id }) => id === revisionId),
    );
    const apis = {
      knowledge: {
        readKnowledgeRevision,
        readKnowledgeRevisionFigures: async () => ({
          figures: versions.map(({ id }, index) => ({
            revisionId: id,
            added: index + 4,
            removed: 0,
          })),
        }),
      },
    } as unknown as DaemonApis;
    ({ root, container } = openRoot());
    await act(async () =>
      root!.render(
        <KnowledgeHistory
          apis={apis}
          document={aKnowledgeDocument({ rev: 3 })}
          revisions={versions}
          onRestore={async () => undefined}
          onRestoreDocument={() => undefined}
        />,
      ),
    );
    const asked = (): string[] =>
      readKnowledgeRevision.mock.calls.map(([{ revisionId }]) => revisionId);
    const pick = (index: number): Promise<void> =>
      act(async () =>
        container!.querySelectorAll<HTMLElement>('li button')[index]!.click(),
      );
    expect(asked()).toEqual(['rev-3']);
    expect(
      [...container.querySelectorAll('li')].map(
        (row) => /\+\d/.exec(row.textContent)?.[0],
      ),
    ).toEqual(['+4', '+5', '+6']);

    await pick(2);
    expect(container.textContent).toContain('Restore version 1');
    await pick(0);
    await pick(2);

    expect(asked()).toEqual(['rev-3', 'rev-1']);
  });

  it('stops loading a version that could not be read, also once its error is dismissed', async () => {
    const apis = {
      knowledge: {
        readKnowledgeRevision: () => Promise.reject(new Error('no answer')),
        readKnowledgeRevisionFigures: async () => ({ figures: [] }),
      },
    } as unknown as DaemonApis;
    ({ root, container } = openRoot());
    await act(async () =>
      root!.render(
        <KnowledgeHistory
          apis={apis}
          document={aKnowledgeDocument()}
          revisions={[aKnowledgeRevision({ status: 'applied', rev: 7 })]}
          onRestore={async () => undefined}
          onRestoreDocument={() => undefined}
        />,
      ),
    );
    expect(container.textContent).toContain('no answer');

    await act(async () =>
      container!
        .querySelector<HTMLElement>('[aria-label="Dismiss error"]')!
        .click(),
    );

    expect(container.textContent).not.toContain('Loading this version');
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
