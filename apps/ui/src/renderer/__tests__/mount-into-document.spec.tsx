// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mountIntoDocument, mountRoots } from './mount-into-document';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let unmounted: string[] = [];
let mountedInTest: string[] = [];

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
  beforeEach(() => {
    unmounted = [];
    mountedInTest = [];
  });

  // After hooks run in reverse order, so this one runs once the helper's own has cleaned up.
  afterEach(() => {
    expect(unmounted.sort()).toEqual(mountedInTest.sort());
    expect(document.body.childElementCount).toBe(0);
  });

  const render = mountIntoDocument();

  it('mounts each call into a container of its own on the document', () => {
    const first = render(<Probe name="first" />);
    const second = render(<Probe name="second" />);
    mountedInTest = ['first', 'second'];
    expect(first).not.toBe(second);
    expect(document.body.textContent).toBe('firstsecond');
  });

  it('unmounts and removes every mount of a test once it ends, not only the last', () => {
    render(<Probe name="earlier" />);
    render(<Probe name="later" />);
    mountedInTest = ['earlier', 'later'];
    expect(unmounted).toEqual([]);
    expect(document.body.childElementCount).toBe(2);
  });
});

describe('mountRoots', () => {
  let detached: HTMLDivElement;
  beforeEach(() => {
    unmounted = [];
    mountedInTest = [];
    detached = document.createElement('div');
  });

  afterEach(() => {
    expect(unmounted.sort()).toEqual(mountedInTest.sort());
    expect(document.body.childElementCount).toBe(0);
  });

  const openRoot = mountRoots();

  it('hands out a root on an attached container, or on the element given as it is', () => {
    const own = openRoot();
    const given = openRoot(detached);
    act(() => {
      own.root.render(<Probe name="own" />);
      given.root.render(<Probe name="given" />);
    });
    mountedInTest = ['own', 'given'];
    expect(own.container.isConnected).toBe(true);
    expect(given.container).toBe(detached);
    expect(detached.isConnected).toBe(false);
    expect(document.body.textContent).toBe('own');
  });

  it('unmounts and removes an element the spec attached itself', () => {
    const list = document.body.appendChild(document.createElement('ul'));
    const { root } = openRoot(list);
    act(() => {
      root.render(<Probe name="attached" />);
    });
    mountedInTest = ['attached'];
    expect(list.textContent).toBe('attached');
  });
});
