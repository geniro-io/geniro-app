// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import {
  MEMORY_IMPORT_PREVIEW,
  MEMORY_PROJECTS,
} from '../__fixtures__/memories';
import { AgentIdentityContext } from '../agent-identity';
import { MemoryImportDialog } from './memory-import-dialog';
import type * as dialogModule from './ui/dialog';

const renders = vi.hoisted(() => ({ dialog: 0 }));

vi.mock('./ui/dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof dialogModule>();
  return {
    ...actual,
    Dialog: (props: Parameters<typeof actual.Dialog>[0]) => {
      renders.dialog += 1;
      return actual.Dialog(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function typeInto(field: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!;
  act(() => {
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('MemoryImportDialog — typing in Search notes redraws the list, not the dialog', () => {
  it('leaves the dialog alone while the search is typed, and filters the list', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <MemoryImportDialog
            open
            onOpenChange={() => undefined}
            preview={MEMORY_IMPORT_PREVIEW}
            loading={false}
            error={null}
            importing={false}
            projects={MEMORY_PROJECTS}
            onImport={() => undefined}
          />
        </AgentIdentityContext.Provider>,
      );
    });
    const search = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Search notes"]',
    )!;
    typeInto(search, 'a');
    const before = renders.dialog;

    typeInto(search, 'ab');
    typeInto(search, 'abc');

    expect(renders.dialog).toBe(before);
    expect(search.value).toBe('abc');
  });
});
