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
  it('keeps a long name ahead of the job title beside it, and gives what they do two lines', () => {
    const { root, container } = openRoot();
    act(() =>
      root.render(
        <PersonCard
          label="Open The One Above All"
          onOpen={() => undefined}
          avatar={() => null}
          name="The One Above All"
          aside="Advisor of the whole platform team"
          job="Advisor who answers only when the user asks for it"
          foot="gpt-6.3-astra"
        />,
      ),
    );

    const name = container.querySelector('[title="The One Above All"]')!;
    expect(name.nextElementSibling!.className.split(' ')).toContain(
      'shrink-[9999]',
    );
    expect(
      name.parentElement!.nextElementSibling!.firstElementChild!.className,
    ).toContain('line-clamp-2');
  });
});
