// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { KeptMap } from './kept-map';

const isText = (value: unknown): value is string => typeof value === 'string';
const opened = (): KeptMap<string> => new KeptMap('geniro.test', isText);

describe('KeptMap', () => {
  it('holds after a reload what was set and not dropped', () => {
    const map = opened();
    map.set('a', 'one').set('b', 'two');
    map.delete('a');

    expect([...opened()]).toEqual([['b', 'two']]);
  });

  it('keeps what another tab set since it was opened', () => {
    const [mac, phone] = [opened(), opened()];
    mac.set('a', 'one');
    phone.set('b', 'two');
    phone.delete('b');
    phone.set('c', 'three');

    expect([...opened().keys()]).toEqual(['a', 'c']);
  });

  it('passes over a value another version wrote', () => {
    localStorage.setItem('geniro.test', JSON.stringify({ a: 1, b: 'two' }));

    expect([...opened()]).toEqual([['b', 'two']]);
  });
});
