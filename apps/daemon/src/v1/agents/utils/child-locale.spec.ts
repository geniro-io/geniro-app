import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  FALLBACK_UTF8_LOCALE,
  SYSTEM_LOCALE_ENV,
  utf8LocaleOf,
  withUtf8Locale,
} from './child-locale';

describe('utf8LocaleOf', () => {
  let dir = '';

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'child-locale-'));
    for (const name of ['ru_RU.UTF-8', 'zh_CN.UTF-8', 'de_DE.UTF-8']) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, 'LC_CTYPE'), '');
    }
    mkdirSync(join(dir, 'fr_FR.UTF-8'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('turns an installed system locale into its UTF-8 name', () => {
    expect(utf8LocaleOf('ru-RU', dir)).toBe('ru_RU.UTF-8');
    expect(utf8LocaleOf('de_DE', dir)).toBe('de_DE.UTF-8');
  });

  it('keeps only the language and region of a longer tag', () => {
    expect(utf8LocaleOf('zh-Hans-CN', dir)).toBe('zh_CN.UTF-8');
  });

  it('falls back when the locale has no installed UTF-8 character table', () => {
    expect(utf8LocaleOf('en-AE', dir)).toBe(FALLBACK_UTF8_LOCALE);
    expect(utf8LocaleOf('fr-FR', dir)).toBe(FALLBACK_UTF8_LOCALE);
  });

  it.each([
    undefined,
    '',
    '   ',
    'ru',
    'es-419',
    'not a locale',
    'ru_RU@rg=dezzzz',
    '../ru-RU',
  ])('falls back for %j', (value) => {
    expect(utf8LocaleOf(value, dir)).toBe(FALLBACK_UTF8_LOCALE);
  });
});

describe('withUtf8Locale', () => {
  const saved = process.env[SYSTEM_LOCALE_ENV];

  beforeEach(() => {
    process.env[SYSTEM_LOCALE_ENV] = 'not a locale';
  });

  afterEach(() => {
    if (saved === undefined) {
      delete process.env[SYSTEM_LOCALE_ENV];
    } else {
      process.env[SYSTEM_LOCALE_ENV] = saved;
    }
  });

  it('adds a UTF-8 LANG when no locale variable is set', () => {
    expect(withUtf8Locale({ PATH: '/bin' })).toEqual({
      PATH: '/bin',
      LANG: FALLBACK_UTF8_LOCALE,
    });
  });

  it('treats an empty locale variable as unset', () => {
    expect(withUtf8Locale({ LANG: '', LC_ALL: '', LC_CTYPE: '' }).LANG).toBe(
      FALLBACK_UTF8_LOCALE,
    );
  });

  it.each([
    [{ LANG: 'C' }],
    [{ LC_ALL: 'de_DE.UTF-8' }],
    [{ LC_CTYPE: 'UTF-8' }],
  ])('leaves %j as it is', (env) => {
    expect(withUtf8Locale(env)).toEqual(env);
  });

  it("names the daemon's system locale when it is installed, re-read on a change", () => {
    const dir = mkdtempSync(join(tmpdir(), 'child-locale-'));
    try {
      mkdirSync(join(dir, 'ru_RU.UTF-8'));
      writeFileSync(join(dir, 'ru_RU.UTF-8', 'LC_CTYPE'), '');
      process.env[SYSTEM_LOCALE_ENV] = 'ru-RU';

      expect(withUtf8Locale({}, dir).LANG).toBe('ru_RU.UTF-8');

      process.env[SYSTEM_LOCALE_ENV] = 'en-AE';

      expect(withUtf8Locale({}, dir).LANG).toBe(FALLBACK_UTF8_LOCALE);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
