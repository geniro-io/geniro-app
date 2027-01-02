// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  pickedElementOf,
  plainAddress,
  READ_ELEMENT,
  type ReadElement,
  withoutSecrets,
} from './picked-element';

const read = (selector: string): ReadElement => {
  const element = document.querySelector(selector);
  const evaluate = new Function(`return (${READ_ELEMENT})`) as () => (
    this: Element | null,
  ) => ReadElement;
  return evaluate().call(element);
};

describe('what leaves a page with an element the user picked', () => {
  beforeEach(() => {
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    // jsdom lays nothing out, so every element reads as drawn.
    Element.prototype.checkVisibility = function (this: Element): boolean {
      return this.closest('[hidden]') === null;
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('holds no value of a field inside it, hidden or not', () => {
    document.body.innerHTML = `<form id="pay"><label>Password</label>
      <input type="password" value="hunter2"><input type="hidden" value="csrf-1">
      <input value="typed"><textarea>draft words</textarea>
      <select><option>chosen</option></select>
      <p hidden>not drawn</p><button>Pay</button></form>`;

    const answer = read('#pay');

    expect(answer).toMatchObject({
      tag: 'form',
      selector: '#pay',
      text: 'Password Pay',
    });
    expect(JSON.stringify(answer)).not.toMatch(
      /hunter2|csrf-1|typed|draft words|chosen|not drawn/,
    );
  });

  it('holds no value of a field that was picked itself', () => {
    document.body.innerHTML =
      '<textarea aria-label="Notes">private words</textarea>';

    expect(read('textarea')).toMatchObject({ text: '', label: 'Notes' });
  });

  it('finds the element again by its selector, in a list of alike ones', () => {
    document.body.innerHTML =
      '<ul><li>one</li><li>two</li></ul><ul><li>three</li></ul>';

    const { selector } = read('ul:nth-of-type(1) > li:nth-of-type(2)');

    expect(document.querySelector(selector)?.textContent).toBe('two');
  });

  it('leaves the query, the hash and the credentials of the address behind', () => {
    const element = pickedElementOf({
      read: {
        tag: 'button',
        selector: 'button',
        text: 'Pay',
        label: '',
        url: 'https://frame.test/in?token=b#c',
      },
      role: 'button',
      name: 'Pay',
      pageUrl: 'https://ann:pw@shop.test/cart?session=a#top',
      framed: true,
      width: 10.4,
      height: 5,
    });

    expect(element.url).toBe('https://shop.test/cart');
    expect(element.frame).toBe('https://frame.test/in');
    expect(plainAddress('data:text/html,secret')).toBe('data:');
  });

  it.each([
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln',
    'sk-live_abcdefghijklmnop',
    'ghp_0123456789abcdefghijABCDEFGHIJ012345',
    'Bearer abcdef123456',
    'api_key: 9f8e7d6c5b',
  ])('hides %s in its words', (secret) => {
    const clean = withoutSecrets(`Your key ${secret} is ready`);

    expect(clean).toContain('[hidden]');
    expect(clean).not.toContain(secret.split(/[ :.]+/).at(-1));
  });

  it('leaves ordinary words alone', () => {
    const words = 'Continue to payment · Order 1042, 3 items for $61.20';

    expect(withoutSecrets(words)).toBe(words);
  });
});
