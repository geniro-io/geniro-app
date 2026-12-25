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
  it('reads one version at a time, the picked one next, and none again', async () => {
    const versions = [3, 2, 1].map((rev) =>
      aKnowledgeRevision({
        id: `rev-${rev}`,
        status: 'applied',
        rev,
        baseRev: rev - 1,
      }),
    );
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    const apis = {
      knowledge: {
        readKnowledgeRevision: ({ revisionId }: { revisionId: string }) =>
          new Promise((resolve) => {
            asked.push(revisionId);
            answers.push(() =>
              resolve(versions.find(({ id }) => id === revisionId)),
            );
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
    expect(asked).toEqual(['rev-3']);
    await act(async () => answers[0]!());
    expect(asked).toEqual(['rev-3', 'rev-2']);

    await act(async () =>
      container!.querySelectorAll<HTMLElement>('li button')[2]!.click(),
    );
    await act(async () => answers.forEach((answer) => answer()));
    await act(async () => answers.forEach((answer) => answer()));

    expect(asked).toEqual(['rev-3', 'rev-2', 'rev-1']);
    expect(container.textContent).toContain('Restore version 1');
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
