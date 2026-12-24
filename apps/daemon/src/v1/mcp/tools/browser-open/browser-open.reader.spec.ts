import { describe, expect, it } from 'vitest';

import { readBrowserOpen } from './browser-open.reader';

describe('readBrowserOpen', () => {
  it.each([
    [
      { url: ' http://localhost:5173/login ' },
      { kind: 'open', url: 'http://localhost:5173/login' },
    ],
    [
      {
        url: 'https://staging.acme.dev',
        ownCookies: {
          label: 'admin',
          cookies: [{ name: 'sid', value: 'abc', domain: 'staging.acme.dev' }],
        },
      },
      {
        kind: 'open',
        url: 'https://staging.acme.dev',
        ownCookies: {
          label: 'admin',
          cookies: [{ name: 'sid', value: 'abc', domain: 'staging.acme.dev' }],
        },
      },
    ],
    [
      { url: 'https://docs.acme.dev', name: ' API docs ', color: 'teal' },
      {
        kind: 'open',
        url: 'https://docs.acme.dev',
        name: 'API docs',
        color: 'teal',
      },
    ],
  ])('reads %j into the operation main runs', (args, op) => {
    expect(readBrowserOpen(args)).toEqual({ ok: true, query: op });
  });

  it.each([
    {},
    { url: '   ' },
    { url: 'https://a.dev', ownCookies: { cookies: [] } },
    {
      url: 'https://a.dev',
      ownCookies: { label: 'x', cookies: [{ name: 'sid', value: 'v' }] },
    },
    { url: 'https://a.dev', extra: true },
    { url: 'https://a.dev', name: '' },
    { url: 'https://a.dev', name: 'x'.repeat(61) },
    { url: 'https://a.dev', color: 'magenta' },
  ])('refuses %j as malformed', (args) => {
    expect(readBrowserOpen(args)).toMatchObject({ ok: false });
  });
});

describe('readBrowserOpen, a label beside no ownCookies', () => {
  const url = 'https://docs.acme.dev';

  it('reads label as the tab name', () => {
    expect(readBrowserOpen({ url, label: 'API docs' })).toEqual({
      ok: true,
      query: { kind: 'open', url, name: 'API docs' },
    });
  });

  it('refuses a name and a label that disagree', () => {
    expect(readBrowserOpen({ url, name: 'Docs', label: 'Admin' })).toEqual({
      ok: false,
      error: expect.stringContaining('send name once'),
    });
  });

  it('says where a label goes when ownCookies are given', () => {
    expect(
      readBrowserOpen({
        url,
        label: 'admin',
        ownCookies: {
          label: 'admin',
          cookies: [{ name: 'sid', value: 'v', domain: 'docs.acme.dev' }],
        },
      }),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('label goes inside ownCookies'),
    });
  });
});
