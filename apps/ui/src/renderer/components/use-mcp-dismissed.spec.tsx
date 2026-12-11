// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { useMcpDismissed } from './use-mcp-dismissed';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let hook: ReturnType<typeof useMcpDismissed> | null = null;

function Probe(): null {
  hook = useMcpDismissed();
  return null;
}

beforeEach(async () => {
  window.geniro = createPreloadStub();
  root = createRoot(document.createElement('div'));
  await act(async () => {
    root?.render(<Probe />);
  });
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  hook = null;
});

describe('useMcpDismissed', () => {
  it('keeps both of two servers dismissed in quick succession', async () => {
    await act(async () => {
      await Promise.all([hook?.dismiss('k-a'), hook?.dismiss('k-b')]);
    });

    expect((await window.geniro.getSettings()).mcpMigrationDismissed).toEqual([
      'k-a',
      'k-b',
    ]);
  });

  it('keeps the newest 500 dismissed servers, the one just dismissed last', async () => {
    const older = Array.from({ length: 500 }, (_, at) => `k-${at}`);
    await window.geniro.updateSettings({ mcpMigrationDismissed: older });

    await act(async () => {
      await hook?.dismiss('k-new');
    });

    const kept = (await window.geniro.getSettings()).mcpMigrationDismissed;
    expect(kept).toHaveLength(500);
    expect(kept.at(-1)).toBe('k-new');
    expect(kept).not.toContain('k-0');
  });
});
