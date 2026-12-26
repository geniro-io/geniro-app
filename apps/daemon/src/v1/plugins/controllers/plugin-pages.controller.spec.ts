import type { FastifyReply } from 'fastify';
import { describe, expect, it } from 'vitest';

import type { PluginPagesService } from '../services/plugin-pages.service';
import type { BuiltPluginPage } from '../utils/plugin-page-html';
import { PluginPagesController } from './plugin-pages.controller';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const KEY = 'a'.repeat(64);

async function answer(id: string, key: string | undefined) {
  const written = {
    code: 0,
    headers: {} as Record<string, string>,
    removed: [] as string[],
    body: '',
  };
  const reply = {
    code(value: number) {
      written.code = value;
      return this;
    },
    type(value: string) {
      written.headers['content-type'] = value;
      return this;
    },
    header(name: string, value: string) {
      written.headers[name.toLowerCase()] = value;
      return this;
    },
    headers(values: Record<string, string>) {
      for (const [name, value] of Object.entries(values)) {
        written.headers[name.toLowerCase()] = value;
      }
      return this;
    },
    raw: {
      removeHeader(name: string) {
        written.removed.push(name);
      },
    },
    send(body: string) {
      written.body = body;
      return this;
    },
  } as unknown as FastifyReply;
  const pages = {
    document: async (askedId: string, askedKey: string) =>
      askedId === ID && askedKey === KEY
        ? ({
            html: '<p>page</p>',
            csp: "default-src 'none'",
          } satisfies BuiltPluginPage)
        : null,
  } as unknown as PluginPagesService;
  await new PluginPagesController(pages).page(id, key, reply);
  return written;
}

describe('PluginPagesController', () => {
  it('serves the page as HTML under its own policy, frameable, telling no site its address', async () => {
    const written = await answer(ID, KEY);

    expect(written).toMatchObject({ code: 200, body: '<p>page</p>' });
    expect(written.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(written.headers['content-security-policy']).toBe(
      "default-src 'none'",
    );
    expect(written.headers['referrer-policy']).toBe('no-referrer');
    expect(written.headers['x-content-type-options']).toBe('nosniff');
    expect(written.removed).toContain('X-Frame-Options');
  });

  it('gives a wrong key, a missing one and an unknown page the same 404', async () => {
    const answers = [
      await answer(ID, 'b'.repeat(64)),
      await answer(ID, undefined),
      await answer('gone', KEY),
    ];

    for (const written of answers) {
      expect(written).toEqual(answers[0]);
      expect(written).toMatchObject({ code: 404, body: 'not found' });
    }
  });
});
