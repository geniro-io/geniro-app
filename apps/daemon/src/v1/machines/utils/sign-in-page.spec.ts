import { expect, it } from 'vitest';

import { vendorPage } from './sign-in-page';

const HOSTS = ['vendor.test'];

it('takes a page of the vendor, whatever it asks for', () => {
  const page =
    'https://vendor.test/authorize?state=s&redirect_uri=http%3A%2F%2Flocalhost%3A1%2Fback';
  expect(vendorPage(page, HOSTS)).toBe(page);
});

it.each([
  'http://vendor.test/authorize',
  'https://other.test/authorize',
  'https://vendor.test.other.test/',
  'https://vendor.test@other.test/',
  'https://user:word@vendor.test/',
  'https://vendor.test:8443/',
  'file:///Applications/Calculator.app',
  'x-apple.systempreferences:com.apple.preference.security',
  'javascript:alert(1)',
  '-a Calculator',
  '',
  `https://vendor.test/${'a'.repeat(8_000)}`,
])('refuses %s', (page) => {
  expect(() => vendorPage(page, HOSTS)).toThrow('nothing was opened');
});
