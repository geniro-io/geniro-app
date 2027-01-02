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

const pickedOf = (element: ReadElement) =>
  pickedElementOf({
    read: element,
    role: '',
    pageUrl: 'https://shop.test/',
    framed: false,
    width: 10,
    height: 10,
  });

/** Made-up keys in the shape each vendor gives them, in two parts so that no scanner takes one for real. */
const KEYS = [
  ['sk_live_', 'a1B2c3D4e5F6g7H8i9J0k1L2'],
  ['sk-ant-api03-', 'a1B2-c3D4_e5F6-g7H8i9'],
  ['sk-proj-', 'abCDefGHijKLmnOPqrSTuv'],
  ['rk_test_', 'a1B2c3D4e5F6g7H8'],
  ['ghp_', 'a1B2c3D4e5F6g7H8i9J0a1B2c3D4e5F6g7H8'],
  ['github_pat_', '11ABCDEFG0a1B2c3D4e5F6'],
  ['glpat-', 'a1B2c3D4e5F6g7H8i9J0'],
  ['xoxb-', '123456789012-a1B2c3D4e5F6'],
  ['AKIA', 'IOSFODNN7EXAMPLE'],
  ['AIza', 'SyA1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q'],
] as const;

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

  it.each([
    ['its label', '<label>ZIP <input id="it" value="94105"></label>', 'ZIP'],
    [
      'the element that labels it',
      '<b id="by">Card number</b><input id="it" aria-labelledby="by">',
      'Card number',
    ],
    [
      'its label without the field that label holds',
      '<label><input id="it" type="checkbox"> Remind in <input value="5"> days</label>',
      'Remind in days',
    ],
    [
      'the words on it',
      '<input id="it" type="submit" value="Pay now">',
      'Pay now',
    ],
    ['its words', '<button id="it" title="Shop">Pay</button>', 'Pay'],
    [
      'the picture on it',
      '<button id="it"><img alt="Search"></button>',
      'Search',
    ],
    [
      'the title of its drawing',
      '<button id="it"><svg><title>Close</title></svg></button>',
      'Close',
    ],
    ['its tag', '<button id="it"><input value="94105"></button>', '<button>'],
  ])('calls an element by %s', (_what, html, name) => {
    document.body.innerHTML = html;

    expect(pickedOf(read('#it')).name).toBe(name);
  });

  it('reads the words a page hands to a component of its own, and no field in it', () => {
    document.body.innerHTML = '<x-button id="it">Pay</x-button>';
    document.querySelector('#it')!.attachShadow({ mode: 'open' }).innerHTML =
      '<button><slot></slot> now <input value="94105"></button>';

    expect(read('#it').text).toBe('Pay now');
  });

  it.each([
    ['an editor', '<div id="it" contenteditable>my private words</div>', '#it'],
    [
      'a part of an editor',
      '<div contenteditable="true"><p><b id="it">my private words</b></p></div>',
      '#it',
    ],
    [
      'what stands round an editor',
      '<section id="it"><h2>Reply</h2><div contenteditable>my private words</div></section>',
      '#it',
    ],
    [
      'a choice of a list',
      '<select><option id="it">my private words</option></select>',
      '#it',
    ],
  ])('holds nothing the user wrote in %s', (_what, html, selector) => {
    document.body.innerHTML = html;

    expect(JSON.stringify(read(selector))).not.toContain('private');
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
        hint: '',
        url: 'https://frame.test/in?token=b#c',
      },
      role: 'button',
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

  it.each([
    ['#', 'sku-selector-button'],
    ['#', 'skip-to-main-content'],
    ['#', 'ghost-button-primary'],
    ['.', 'pkg-version-label'],
    ['#', 'checkout_shipping_address_line_2_field'],
    ['#', 'ASIA-PACIFIC-REGION'],
  ])(
    'names an element by a selector that finds it again: %s%s',
    (mark, name) => {
      document.body.innerHTML = `<p></p><p ${mark === '#' ? 'id' : 'data-testid'}="${name}">x</p>`;

      const picked = pickedOf(read('p:nth-of-type(2)'));

      expect(picked.selector).not.toContain('[hidden]');
      expect(document.querySelector(picked.selector)?.textContent).toBe('x');
    },
  );

  it.each(KEYS)(
    'finds an element whose id is a key (%s…) without giving the key away',
    (start, rest) => {
      const key = start + rest;
      document.body.innerHTML = `<p>one</p><p id="${key}">two</p>`;

      const { selector } = pickedOf(read('p:nth-of-type(2)'));

      expect(selector).not.toContain(rest);
      expect(document.querySelector(selector)?.textContent).toBe('two');
    },
  );

  it.each(KEYS)('hides a key that starts with %s', (start, rest) => {
    expect(withoutSecrets(`Your key ${start}${rest} is ready`)).toBe(
      'Your key [hidden] is ready',
    );
  });

  it('leaves ordinary words alone', () => {
    const words = 'Continue to payment · Order 1042, 3 items for $61.20';

    expect(withoutSecrets(words)).toBe(words);
  });
});
