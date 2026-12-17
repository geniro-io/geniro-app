// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { ApprovalCard } from './approval-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const purposeOf = (el: HTMLElement): string | null | undefined =>
  el.querySelector('[data-slot="approval-script-purpose"]')?.textContent;

describe('ApprovalCard asked by a script', () => {
  it('names the script purpose above a card a script asked', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls' }}
        verdict={null}
        onRespond={vi.fn()}
        scriptPurpose="Mark the first task done"
      />,
    );
    expect(purposeOf(el)).toBe(
      'From the agent’s script: “Mark the first task done”',
    );
  });

  it('draws no script line on a card no script asked, with no purpose given', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(
      el.querySelector('[data-slot="approval-script-purpose"]'),
    ).toBeNull();
  });

  it('draws no script line when the purpose is null', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls' }}
        verdict={null}
        onRespond={vi.fn()}
        scriptPurpose={null}
      />,
    );
    expect(
      el.querySelector('[data-slot="approval-script-purpose"]'),
    ).toBeNull();
  });
});
