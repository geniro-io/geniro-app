// @vitest-environment jsdom
import { useEffect } from 'react';
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from './mount-into-document';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();
const unmounted: string[] = [];

function Probe({ name }: { name: string }) {
  useEffect(
    () => () => {
      unmounted.push(name);
    },
    [name],
  );
  return <span>{name}</span>;
}

describe('mountIntoDocument', () => {
  it('mounts each call into a container of its own on the document', () => {
    const first = render(<Probe name="first" />);
    const second = render(<Probe name="second" />);
    expect(first).not.toBe(second);
    expect(document.body.textContent).toBe('firstsecond');
  });

  it('unmounted and removed every mount of the test before, not only the last', () => {
    expect(unmounted.sort()).toEqual(['first', 'second']);
    expect(document.body.childElementCount).toBe(0);
  });
});
