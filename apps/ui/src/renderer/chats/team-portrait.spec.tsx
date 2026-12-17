// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { ApprovalText } from './team-portrait';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

function textOf(mode: Parameters<typeof ApprovalText>[0]['mode']): string {
  const container = document.createElement('div');
  act(() => {
    openRoot(container).root.render(<ApprovalText mode={mode} />);
  });
  return container.innerHTML;
}

describe('ApprovalText', () => {
  it('shows autoReview as plain Auto review, without the warning of an unasked run', () => {
    const html = textOf('autoReview');
    expect(html).toContain('Auto review');
    expect(html).not.toContain('text-warning');
  });

  it('warns for auto', () => {
    const html = textOf('auto');
    expect(html).toContain('Runs without asking');
    expect(html).toContain('text-warning');
  });
});
