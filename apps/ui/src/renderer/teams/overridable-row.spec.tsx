// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OverridableRow } from './overridable-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(node: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}

describe('OverridableRow', () => {
  it('shows the Team tag at rest, with no reset and no project name', () => {
    const host = render(
      <OverridableRow
        label="Model"
        projectName="Billing API"
        overridden={false}
        teamValue="opus"
        onReset={() => undefined}>
        <span>opus</span>
      </OverridableRow>,
    );
    const mark = host.querySelector('[data-slot="scope-mark"]');
    expect(mark?.getAttribute('data-scope')).toBe('team');
    expect(mark?.textContent).toBe('Team');
    expect(host.querySelector('button')).toBeNull();
  });

  it('names the project and offers a reset once overridden, with no accent edge', () => {
    const onReset = vi.fn();
    const host = render(
      <OverridableRow
        label="Model"
        projectName="Billing API"
        overridden
        teamValue="opus"
        onReset={onReset}>
        <span>sonnet</span>
      </OverridableRow>,
    );
    const mark = host.querySelector('[data-slot="scope-mark"]');
    expect(mark?.getAttribute('data-scope')).toBe('project');
    expect(mark?.textContent).toContain('Billing API');
    const reset = host.querySelector<HTMLButtonElement>('button')!;
    expect(reset.getAttribute('aria-label')).toBe(
      'Reset Model to the team’s for Billing API',
    );
    act(() => reset.click());
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(
      host.querySelector('[data-slot="overridable-row"]')?.className,
    ).not.toContain('inset_2px');
    expect(host.textContent).toContain('Team: opus');
  });
});
