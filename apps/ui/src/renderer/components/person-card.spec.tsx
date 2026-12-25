// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { PersonCard } from './person-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

describe('PersonCard', () => {
  it('on a phone, moves what a person runs on under a long name instead of cutting the name', () => {
    const { root, container } = openRoot();
    act(() =>
      root.render(
        <PersonCard
          label="Open The One Above All"
          onOpen={() => undefined}
          avatar={() => null}
          name="The One Above All"
          job="Advisor who answers only when the user asks for it"
          foot="gpt-6.3-astra"
        />,
      ),
    );

    const foot = container.querySelector('[data-slot="person-foot"]')!;
    const job = container.querySelector(
      '[title="The One Above All"]',
    )!.nextElementSibling!;
    expect(foot.parentElement!.className.split(' ')).toContain(
      'max-sm:flex-wrap',
    );
    expect(foot.className).not.toMatch(/max-sm:(max-)?w-/);
    expect(job.className.split(' ')).toEqual(
      expect.arrayContaining(['max-sm:w-0', 'max-sm:min-w-full']),
    );
  });
});
