import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchLatestRelease, type ReleaseQuery } from './updater';

const STABLE: ReleaseQuery = { channel: 'stable', current: '0.0.1' };

function feedResponse(
  body: unknown,
  { ok = true, status = 200 }: { ok?: boolean; status?: number } = {},
): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

function asset(name: string): Record<string, string> {
  return {
    name,
    browser_download_url: `https://example.test/download/${name}`,
  };
}

/** One entry of the release list, shaped as GitHub sends it. */
function release(
  tag: string,
  assets: string[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { tag_name: tag, assets: assets.map(asset), ...extra };
}

/** The macOS pair a finished build attaches, for the version in `tag`. */
function macAssets(version: string): string[] {
  return [
    `Geniro-${version}-arm64.dmg`,
    `Geniro-${version}-arm64-mac.zip`,
    'SHA256SUMS.txt',
  ];
}

function mockFetch(impl: () => Promise<Response> | Response): void {
  vi.stubGlobal('fetch', vi.fn(impl));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchLatestRelease', () => {
  it('resolves the version, the macOS zip and the checksum file', async () => {
    mockFetch(() => feedResponse([release('v1.4.0', macAssets('1.4.0'))]));

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup).toEqual({
      ok: true,
      release: {
        version: '1.4.0',
        zip: {
          name: 'Geniro-1.4.0-arm64-mac.zip',
          url: 'https://example.test/download/Geniro-1.4.0-arm64-mac.zip',
          size: null,
        },
        checksums: {
          name: 'SHA256SUMS.txt',
          url: 'https://example.test/download/SHA256SUMS.txt',
          size: null,
        },
      },
      // The newest tag and the newest installable one are the same release
      // here, which is the ordinary case — see the pair of tests below for the
      // window in which they are not.
      published: '1.4.0',
      heldBeta: null,
    });
  });

  it('reports a release with no checksum file as one, rather than hiding it', async () => {
    mockFetch(() =>
      feedResponse([release('v1.4.0', ['Geniro-1.4.0-arm64-mac.zip'])]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    // The lookup still succeeds — the REFUSAL belongs to the installer, which
    // is the only place that knows the digest is load-bearing. Surfacing it as
    // a failed check here would hide a real release from the user.
    expect(lookup.ok && lookup.release?.checksums).toBeNull();
  });

  it('offers the newest release that HAS an archive, not the newest release', async () => {
    // The four-minute window after every release: the tag is cut and the
    // release published, and the macOS build attaches the archive minutes
    // later. Reverting to reading only the newest entry fails here — the
    // lookup goes back to `ok: false` and the user is shown an error about a
    // release that is merely still building.
    mockFetch(() =>
      feedResponse([
        release('v1.48.4', []),
        release('v1.48.3', macAssets('1.48.3')),
      ]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok && lookup.release?.version).toBe('1.48.3');
  });

  it('skips drafts and pre-releases, which /releases/latest used to filter', async () => {
    mockFetch(() =>
      feedResponse([
        release('v2.0.0', macAssets('2.0.0'), { draft: true }),
        release('v1.9.0', macAssets('1.9.0'), { prerelease: true }),
        release('v1.8.0', macAssets('1.8.0')),
      ]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok && lookup.release?.version).toBe('1.8.0');
  });

  it('orders by VERSION, not by the feed’s order', async () => {
    // GitHub lists by tag date, and `1.10.0` sorts before `1.9.0` in any
    // string comparison — so the newest must be chosen the same numeric way
    // `isNewerVersion` decides whether to offer it at all.
    mockFetch(() =>
      feedResponse([
        release('v1.9.0', macAssets('1.9.0')),
        release('v1.10.0', macAssets('1.10.0')),
      ]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok && lookup.release?.version).toBe('1.10.0');
  });

  it('fails when NO release publishes a macOS archive, naming the newest tag', async () => {
    mockFetch(() =>
      feedResponse([
        release('v1.4.0', ['notes.txt']),
        release('v1.3.0', ['notes.txt']),
      ]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    // "No release carries an archive" and "1.4.0's archive is still uploading"
    // send the user to different places, and only the second is worth
    // waiting out.
    expect(lookup).toEqual({
      ok: false,
      error: 'Geniro 1.4.0 is published, but carries no macOS archive',
    });
  });

  it('reports the newest PUBLISHED tag even when only an older one is installable', async () => {
    // The window this exists for: publishing a release and uploading its macOS
    // archive are two steps, and between them the newest tag carries nothing.
    // Reading only the installable release, the caller cannot tell "you are on
    // the latest" from "the latest is not downloadable yet" — REPORTED as
    // "terminal not saying truth, there is a new version".
    mockFetch(() =>
      feedResponse([
        release('v1.5.0', ['notes.txt']),
        release('v1.4.0', macAssets('1.4.0')),
      ]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok).toBe(true);
    expect(lookup.ok && lookup.release?.version).toBe('1.4.0');
    expect(lookup.ok && lookup.published).toBe('1.5.0');
  });

  it('ignores a draft or pre-release when naming the newest published tag', async () => {
    // The published version must not report something the app would refuse to
    // install anyway — a nightly pre-release would otherwise make every stable
    // install permanently "behind".
    mockFetch(() =>
      feedResponse([
        release('v2.0.0', macAssets('2.0.0'), { prerelease: true }),
        release('v1.9.0', macAssets('1.9.0'), { draft: true }),
        release('v1.4.0', macAssets('1.4.0')),
      ]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok && lookup.published).toBe('1.4.0');
  });

  it('sends a User-Agent (GitHub rejects the API without one)', async () => {
    let sentHeaders: Record<string, string> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        sentHeaders = init?.headers as Record<string, string>;
        return Promise.resolve(
          feedResponse([release('v1.0.0', macAssets('1.0.0'))]),
        );
      }),
    );

    await fetchLatestRelease(STABLE);

    expect(sentHeaders?.['User-Agent']).toBeTruthy();
  });

  it('maps a non-OK feed response to a structured error, never a throw', async () => {
    mockFetch(() => feedResponse({}, { ok: false, status: 503 }));

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup).toEqual({
      ok: false,
      error: 'release feed returned HTTP 503',
      cause: expect.objectContaining({ status: 503 }),
    });
  });

  it('maps a network failure to a structured error, never a throw', async () => {
    mockFetch(() => {
      throw new Error('network down');
    });

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok).toBe(false);
    expect(!lookup.ok && lookup.error).toContain('network down');
  });

  it('names GitHub and the wait when the feed does not answer in time', async () => {
    const timedOut = AbortSignal.timeout(0);
    await new Promise((resolve) => {
      timedOut.addEventListener('abort', resolve);
    });
    mockFetch(() => Promise.reject(timedOut.reason as Error));

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup).toEqual({
      ok: false,
      error: 'GitHub did not answer within 10s',
      cause: timedOut.reason,
    });
  });

  it('maps an unreadable tag to a structured error', async () => {
    mockFetch(() =>
      feedResponse([{ tag_name: 42, assets: [asset('Geniro-x-mac.zip')] }]),
    );

    const lookup = await fetchLatestRelease(STABLE);

    // A release whose version cannot be parsed is one this app cannot compare
    // against its own, so it is not a candidate however many assets it has.
    expect(lookup).toEqual({
      ok: false,
      error: 'no published release carries a macOS archive',
    });
  });

  it('maps a feed that is not a list to a structured error', async () => {
    // The shape `/releases/latest` returns, in case the endpoint is ever
    // changed back by hand: a single object is not something to iterate.
    mockFetch(() => feedResponse({ tag_name: 'v1.4.0', assets: [] }));

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup).toEqual({
      ok: false,
      error: 'could not read the release feed',
    });
  });
});

/** Every way a release's own file can fail to answer, short of a 404. */
const UNREADABLE: [string, () => Promise<Response>][] = [
  ['HTTP 503', async () => new Response('busy', { status: 503 })],
  ['HTTP 403', async () => new Response('limit', { status: 403 })],
  [
    'a timeout',
    () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
  ],
  ['a dropped connection', () => Promise.reject(new TypeError('fetch failed'))],
  ['a page instead of the file', async () => new Response('<html></html>')],
  ['an answer cut short', async () => new Response('{"version":')],
  ['no word on it', async () => new Response('{"version":"1.452.0"}')],
];

describe('fetchLatestRelease once the API refuses for its request limit', () => {
  const REPO = 'https://github.com/geniro-io/geniro-app/releases';
  const SUMS = `${REPO}/download/v1.4.0/SHA256SUMS.txt`;
  const DIGEST = 'a'.repeat(64);

  /** The API refused, then the checksum file's redirect and body. */
  function limited({
    status = 403,
    location = SUMS,
    sums = [`${DIGEST}  Geniro-1.4.0-arm64-mac.zip`],
    releaseJson = async () => new Response('{"containsBeta":null}'),
  }: {
    status?: number;
    location?: string;
    sums?: string[];
    releaseJson?: () => Promise<Response>;
  } = {}) {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(url);
        if (url.startsWith('https://api.github.com/')) {
          return Promise.resolve(
            new Response('rate limit', {
              status,
              headers: {
                'x-ratelimit-remaining': '0',
                'x-ratelimit-reset': '1797265019',
              },
            }),
          );
        }
        if (url.endsWith('/release.json')) {
          return releaseJson();
        }
        return Promise.resolve(
          url.endsWith('/latest/download/SHA256SUMS.txt')
            ? new Response(null, { status: 302, headers: { location } })
            : new Response(`${sums.join('\n')}\n`),
        );
      }),
    );
    return asked;
  }

  it('keeps a beta on Stable held when only the checksum file can be read', async () => {
    limited();

    expect(
      await fetchLatestRelease({ channel: 'stable', current: '1.5.0-beta.2' }),
    ).toMatchObject({
      ok: true,
      release: { version: '1.4.0' },
      heldBeta: { latestStable: '1.4.0' },
    });
  });

  it('holds a beta whose newer stable, read off the checksum file, does not contain it', async () => {
    limited();

    expect(
      await fetchLatestRelease({ channel: 'stable', current: '1.4.0-beta.2' }),
    ).toEqual({
      ok: true,
      release: null,
      published: '1.4.0',
      heldBeta: { latestStable: '1.4.0' },
    });
  });

  it.each(UNREADABLE)(
    'keeps the refusal on Stable when a newer stable cannot say which beta it contains: %s',
    async (_what, releaseJson) => {
      limited({ releaseJson });

      expect(
        await fetchLatestRelease({
          channel: 'stable',
          current: '1.4.0-beta.2',
        }),
      ).toMatchObject({
        ok: false,
        cause: expect.objectContaining({ status: 403 }),
      });
    },
  );

  describe('on Beta', () => {
    const BETA = '1.452.0-beta.7';

    /** The API refused; the tag feed and each release's own files answer. */
    function limitedOnBeta({
      tags,
      files = {},
      feedStatus = 200,
      answers = {},
    }: {
      tags: string[];
      /** What each version with uploaded files contains (`release.json`), null for a beta. */
      files?: Record<string, string | null>;
      feedStatus?: number;
      /** An answer of its own for one file, as `<version>/<name>`. */
      answers?: Record<string, () => Promise<Response>>;
    }): string[] {
      const asked: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
          asked.push(url);
          if (url.startsWith('https://api.github.com/')) {
            return Promise.resolve(new Response('limit', { status: 403 }));
          }
          if (url === `${REPO}.atom`) {
            const entries = tags.map(
              (tag) =>
                `<entry><id>tag:github.com,2008:Repository/1283692483/${tag}</id><title>${tag}: fix(app): x</title><content type="html">&lt;id&gt;tag:github.com,2008:Repository/1/v9.9.9&lt;/id&gt;</content></entry>`,
            );
            return Promise.resolve(
              new Response(
                `<feed><id>tag:github.com,2008:${REPO}</id>${entries.join('')}</feed>`,
                { status: feedStatus },
              ),
            );
          }
          const [, version = '', name] =
            /\/download\/v([^/]+)\/([^/]+)$/.exec(url) ?? [];
          const answer = answers[`${version}/${name}`];
          if (answer) {
            return answer();
          }
          const contains = files[version];
          if (contains === undefined) {
            return Promise.resolve(new Response('no', { status: 404 }));
          }
          return Promise.resolve(
            name === 'release.json'
              ? new Response(JSON.stringify({ containsBeta: contains }))
              : new Response(
                  `${DIGEST}  Geniro-${version}-arm64.dmg\n${DIGEST}  Geniro-${version}-arm64-mac.zip\n`,
                ),
          );
        }),
      );
      return asked;
    }

    const check = (current: string) =>
      fetchLatestRelease({ channel: 'beta', current });

    it('says up to date when the feed names nothing newer', async () => {
      const asked = limitedOnBeta({
        tags: ['v1.452.0-beta.7', 'v1.452.0-beta.6', 'v1.451.1'],
      });

      expect(await check(BETA)).toMatchObject({
        ok: true,
        release: null,
        heldBeta: null,
      });
      expect(asked).toHaveLength(2);
    });

    it('offers the newest beta by version, with its files', async () => {
      limitedOnBeta({
        tags: ['v1.452.0-beta.9', 'v1.452.0-beta.10', 'v1.452.0-beta.7'],
        files: { '1.452.0-beta.9': null, '1.452.0-beta.10': null },
      });

      const folder = `${REPO}/download/v1.452.0-beta.10`;
      expect(await check(BETA)).toEqual({
        ok: true,
        published: '1.452.0-beta.10',
        heldBeta: null,
        release: {
          version: '1.452.0-beta.10',
          zip: {
            name: 'Geniro-1.452.0-beta.10-arm64-mac.zip',
            url: `${folder}/Geniro-1.452.0-beta.10-arm64-mac.zip`,
            size: null,
          },
          checksums: {
            name: 'SHA256SUMS.txt',
            url: `${folder}/SHA256SUMS.txt`,
            size: null,
          },
        },
      });
    });

    it('passes over a tag whose release has no files, and never calls it published', async () => {
      limitedOnBeta({
        tags: ['v1.452.0-beta.9', 'v1.452.0-beta.8', 'v1.452.0-beta.7'],
        files: { '1.452.0-beta.8': null },
      });
      expect(await check(BETA)).toMatchObject({
        ok: true,
        release: { version: '1.452.0-beta.8' },
        published: '1.452.0-beta.8',
      });

      limitedOnBeta({ tags: ['v1.452.0-beta.8', 'v1.452.0-beta.7'] });
      expect(await check(BETA)).toMatchObject({
        ok: true,
        release: null,
        published: '1.452.0-beta.7',
      });
    });

    it('takes a stable only when it contains the running beta', async () => {
      const tags = ['v1.452.0', 'v1.452.0-beta.7'];

      limitedOnBeta({ tags, files: { '1.452.0': '1.452.0-beta.7' } });
      expect(await check(BETA)).toMatchObject({
        ok: true,
        release: { version: '1.452.0' },
      });

      limitedOnBeta({ tags, files: { '1.452.0': '1.452.0-beta.6' } });
      expect(await check(BETA)).toMatchObject({ ok: true, release: null });

      limitedOnBeta({ tags });
      expect(await check(BETA)).toMatchObject({ ok: true, release: null });
    });

    it.each(
      UNREADABLE.flatMap(([what, answer]) =>
        ['1.452.0/release.json', '1.452.0-beta.8/SHA256SUMS.txt'].map(
          (name) => [name, what, answer] as const,
        ),
      ),
    )(
      'keeps the refusal when %s answers with %s',
      async (name, _what, answer) => {
        limitedOnBeta({
          tags: [`v${name.split('/')[0]}`, `v${BETA}`],
          files: { '1.452.0': BETA },
          answers: { [name]: answer },
        });

        expect(await check(BETA)).toMatchObject({
          ok: false,
          cause: expect.objectContaining({ status: 403 }),
        });
      },
    );

    it.each([
      ['the feed refuses too', { tags: [`v${BETA}`], feedStatus: 429 }],
      ['the feed names no version', { tags: ['search-model-1'] }],
      ['every tag is newer and none has files', { tags: ['v1.452.0-beta.8'] }],
    ])('keeps the refusal when %s', async (_what, given) => {
      limitedOnBeta(given);

      expect(await check(BETA)).toMatchObject({
        ok: false,
        cause: expect.objectContaining({ status: 403 }),
      });
    });
  });

  it.each([403, 429])(
    'reads the latest release off its checksum file instead (HTTP %i)',
    async (status) => {
      limited({ status });

      expect(await fetchLatestRelease(STABLE)).toEqual({
        ok: true,
        published: '1.4.0',
        heldBeta: null,
        release: {
          version: '1.4.0',
          zip: {
            name: 'Geniro-1.4.0-arm64-mac.zip',
            url: `${REPO}/download/v1.4.0/Geniro-1.4.0-arm64-mac.zip`,
            size: null,
          },
          checksums: { name: 'SHA256SUMS.txt', url: SUMS, size: null },
        },
      });
    },
  );

  it.each([
    [
      'a redirect to another place',
      { location: 'https://example.test/v1.4.0/SHA256SUMS.txt' },
    ],
    ['no archive in the file', { sums: [`${DIGEST}  Geniro-1.4.0-arm64.dmg`] }],
    [
      'an archive of another version',
      { sums: [`${DIGEST}  Geniro-1.3.0-arm64-mac.zip`] },
    ],
  ])('keeps the refusal on %s', async (_what, given) => {
    const asked = limited(given);

    expect(await fetchLatestRelease(STABLE)).toMatchObject({
      ok: false,
      error:
        'release feed returned HTTP 403 (x-ratelimit-remaining 0, reset 2026-12-14T16:16:59Z)',
      cause: expect.objectContaining({ status: 403 }),
    });
    expect(asked.some((url) => url.startsWith('https://example.test'))).toBe(
      false,
    );
  });
});

describe('fetchLatestRelease — channels', () => {
  /** A feed and the `release.json` of each stable, answered by URL. */
  function mockFeed(
    feed: unknown[],
    contains: Record<string, string | null | (() => Promise<Response>)> = {},
  ): ReturnType<typeof vi.fn> {
    const fn = vi.fn(async (url: string) => {
      const match = /download\/release-(\d+\.\d+\.\d+)\.json$/.exec(url);
      if (match) {
        const named = contains[match[1]!];
        if (typeof named === 'function') {
          return named();
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              version: match[1],
              containsBeta: named ?? null,
            }),
        } as unknown as Response;
      }
      return feedResponse(feed);
    });
    vi.stubGlobal('fetch', fn);
    return fn;
  }

  /** A stable release with its `release.json` (named per version so the mock can tell them apart). */
  function stable(version: string): Record<string, unknown> {
    return {
      tag_name: `v${version}`,
      assets: [
        ...macAssets(version).map(asset),
        {
          name: 'release.json',
          browser_download_url: `https://example.test/download/release-${version}.json`,
        },
      ],
    };
  }

  function beta(version: string): Record<string, unknown> {
    return release(`v${version}`, macAssets(version), { prerelease: true });
  }

  const twelveBetas = Array.from({ length: 12 }, (_, i) =>
    beta(`1.449.0-beta.${12 - i}`),
  );

  it('reads a hundred releases, so twelve betas above a stable still leave the stable in view', async () => {
    const fn = mockFeed([...twelveBetas, stable('1.448.6')]);

    const lookup = await fetchLatestRelease({
      channel: 'stable',
      current: '1.448.0',
    });

    expect(String(fn.mock.calls[0]?.[0])).toContain('per_page=100');
    expect(lookup.ok && lookup.release?.version).toBe('1.448.6');
  });

  it('offers the newest beta on Beta, ordered by semver (beta.12 over beta.2)', async () => {
    mockFeed([beta('1.449.0-beta.2'), ...twelveBetas, stable('1.448.6')]);

    const lookup = await fetchLatestRelease({
      channel: 'beta',
      current: '1.448.6',
    });

    expect(lookup.ok && lookup.release?.version).toBe('1.449.0-beta.12');
  });

  it('answers up to date, not an error, on Stable when only betas are newer', async () => {
    mockFeed([...twelveBetas, stable('1.448.6')]);

    const lookup = await fetchLatestRelease({
      channel: 'stable',
      current: '1.448.6',
    });

    expect(lookup).toMatchObject({
      ok: true,
      release: { version: '1.448.6' },
      published: '1.448.6',
      heldBeta: null,
    });
  });

  it('never offers a pre-release on Stable even when its flag is missing', async () => {
    mockFeed([
      release('v1.449.0-beta.3', macAssets('1.449.0-beta.3')),
      stable('1.448.6'),
    ]);

    const lookup = await fetchLatestRelease(STABLE);

    expect(lookup.ok && lookup.release?.version).toBe('1.448.6');
  });

  it('keeps a beta install off a stable that does not contain its beta, and takes one that does', async () => {
    mockFeed([stable('1.449.1'), stable('1.449.0'), beta('1.449.1-beta.2')], {
      '1.449.1': '1.449.0-beta.5',
      '1.449.0': '1.449.0-beta.5',
    });

    const held = await fetchLatestRelease({
      channel: 'stable',
      current: '1.449.1-beta.2',
    });
    expect(held).toMatchObject({
      ok: true,
      heldBeta: { latestStable: '1.449.1' },
    });
    expect(held.ok && held.release?.version).not.toBe('1.449.1');

    mockFeed([stable('1.450.0'), stable('1.449.1')], {
      '1.450.0': '1.449.1-beta.4',
      '1.449.1': '1.449.0-beta.5',
    });
    const moved = await fetchLatestRelease({
      channel: 'stable',
      current: '1.449.1-beta.2',
    });
    expect(moved).toMatchObject({
      ok: true,
      release: { version: '1.450.0' },
      heldBeta: null,
    });
  });

  it('reads a stable with no release.json as containing no beta', async () => {
    mockFeed([
      release('v1.449.0', macAssets('1.449.0')),
      beta('1.449.0-beta.2'),
    ]);

    const lookup = await fetchLatestRelease({
      channel: 'beta',
      current: '1.449.0-beta.2',
    });

    expect(lookup.ok && lookup.release?.version).toBe('1.449.0-beta.2');
    expect(lookup.ok && lookup.heldBeta).toBeNull();
  });

  it.each(UNREADABLE)(
    'fails the check when nothing else is newer and a newer stable cannot say which beta it contains: %s',
    async (_what, answer) => {
      for (const channel of ['stable', 'beta'] as const) {
        mockFeed([stable('1.449.0'), beta('1.449.0-beta.2')], {
          '1.449.0': answer,
        });
        expect(
          await fetchLatestRelease({ channel, current: '1.449.0-beta.2' }),
          channel,
        ).toMatchObject({ ok: false });
      }
    },
  );

  it('still offers a newer beta beside a stable that cannot be checked', async () => {
    mockFeed([stable('1.449.0'), beta('1.449.0-beta.3')], {
      '1.449.0': async () => new Response('busy', { status: 503 }),
    });

    expect(
      await fetchLatestRelease({ channel: 'beta', current: '1.449.0-beta.2' }),
    ).toMatchObject({ ok: true, release: { version: '1.449.0-beta.3' } });
  });

  it('applies plain semver for an app on a stable version, without reading release.json', async () => {
    const fn = mockFeed([stable('1.449.1'), stable('1.449.0')]);

    const lookup = await fetchLatestRelease({
      channel: 'stable',
      current: '1.449.0',
    });

    expect(lookup.ok && lookup.release?.version).toBe('1.449.1');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
