// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { AgentIdentityContext } from '../agent-identity';
import {
  blankTriageChoice,
  MemoryTriageSettings,
} from './memory-triage-settings';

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

function render(): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <MemoryTriageSettings
          agents={['claude', 'cursor-agent', 'grok']}
          value={blankTriageChoice('cursor-agent')}
          onChange={() => {}}
          agentsApi={null}
          capabilities={null}
          capabilitiesLoading={false}
          recentConfigDirs={{}}
          configProfiles={[]}
        />
      </AgentIdentityContext.Provider>,
    );
  });
  return container;
}

describe('MemoryTriageSettings', () => {
  it('names each agent in full in its menu, while the chip keeps the short name', () => {
    const el = render();
    const trigger = el.querySelector<HTMLButtonElement>(
      '[data-menu-trigger][aria-label="Agent that sorts"]',
    )!;

    expect(trigger.textContent).toBe('Cursor');
    act(() => {
      trigger.click();
    });
    const labels = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].map(
      (option) =>
        option.querySelector('[data-slot="menu-item-label"]')?.textContent,
    );
    expect(labels).toEqual([
      'Claude (long name)',
      'Cursor (long name)',
      'Grok Build',
    ]);
  });
});
