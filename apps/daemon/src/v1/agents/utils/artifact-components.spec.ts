import { describe, expect, it } from 'vitest';

import {
  ARTIFACT_COMPONENT_STYLE,
  ARTIFACT_COMPONENT_TAGS,
} from './artifact-components';

describe('ARTIFACT_COMPONENT_STYLE', () => {
  it('reads every --geniro- token with its fallback, so a token broken on the root still yields one', () => {
    const reads = [
      ...ARTIFACT_COMPONENT_STYLE.matchAll(/var\(\s*--geniro-[^)]*\)/g),
    ].map((m) => m[0]);
    expect(reads.length).toBeGreaterThan(40);
    for (const read of reads) {
      expect(read, read).toMatch(/^var\(--geniro-[a-z0-9-]+, [^)]+\)$/);
    }
  });

  it('has zero specificity on every rule, so a g-custom block’s own scoped rules win', () => {
    const selectors = ARTIFACT_COMPONENT_STYLE.split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith('}') && !line.startsWith('}'))
      .map((line) => line.replace(/^@(media|container)[^{]*\{\s*/, ''))
      .map((line) => line.slice(0, line.indexOf('{')).trim());
    expect(selectors.length).toBeGreaterThan(60);
    for (const selector of selectors) {
      expect(selector, selector).toMatch(/^:where\(/);
      const outside = selector
        .replace(/:where\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '')
        .replace(/::[a-z-]+$/, '')
        .replace(/^\[hidden\]$/, '');
      expect(outside, selector).toMatch(/^[\s>]*$/);
    }
  });

  it('shows every tab when printed, over the rule that hides a hidden component', () => {
    const rules = ARTIFACT_COMPONENT_STYLE.split('\n').map((line) =>
      line.trim(),
    );
    const hides = rules.findIndex((line) =>
      /^:where\([^)]*g-tab[,)][^)]*\)\[hidden\] \{ display: none !important; \}$/.test(
        line,
      ),
    );
    const print = rules.indexOf('@media print {');
    const shows = rules.findIndex(
      (line, at) =>
        at > print &&
        line ===
          ':where(g-tabs > g-tab)[hidden] { display: block !important; }',
    );

    expect(hides).toBeGreaterThan(-1);
    expect(print).toBeGreaterThan(hides);
    expect(shows).toBeGreaterThan(print);
  });

  it('lifts a tab row’s fade while a tab in it holds keyboard focus', () => {
    const rules = ARTIFACT_COMPONENT_STYLE.split('\n');
    const fade = rules.findIndex((line) =>
      line.startsWith(':where(g-tabs[data-g-over] [data-g="tablist"]) {'),
    );
    const lifted = rules.indexOf(
      ':where(g-tabs[data-g-over] [data-g="tablist"]:has(:focus-visible)) { -webkit-mask-image: none; mask-image: none; }',
    );

    expect(fade).toBeGreaterThan(-1);
    expect(lifted).toBeGreaterThan(fade);
  });

  it('gives running text and lists the same width as the boxes beside them', () => {
    const capped = ARTIFACT_COMPONENT_STYLE.split('\n').filter(
      (line) =>
        /(?<![\w-])(p|ul|ol|blockquote)(?![\w-])[^{]*\{/.test(line) &&
        /(?<![\w-])(max-width|max-inline-size|width|inline-size)\s*:/.test(
          line.slice(line.indexOf('{')),
        ),
    );

    expect(capped).toEqual([]);
  });

  it('styles every component it lists', () => {
    for (const tag of ARTIFACT_COMPONENT_TAGS) {
      expect(ARTIFACT_COMPONENT_STYLE, tag).toMatch(
        new RegExp(`[(,\\s]${tag}[\\s\\[>:),]`),
      );
    }
  });
});
