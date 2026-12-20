import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { freshVocabularyStore } from './__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from './claude/claude.adapter';
import { CodexAdapter } from './codex/codex.adapter';
import { CursorAcpAdapter } from './cursor-acp/cursor-acp.adapter';
import { GrokAdapter } from './grok/grok.adapter';

const LOWERCASE_CLI_NAME =
  /(?<![\w./~-])(grok|codex|claude|cursor-agent|cursor)(?![\w/-]|\.\w)(?! (?:app-server|exec|resume|mcp|login|auth|agent|usage|update|acp|models|status))/;

const LOWERCASE_PRODUCT_NAME = /(?<![\w./~<-])geniro(?![\w/-]|\.\w)/;

const NOT_PROSE_KEYS = new Set(['expiredMarkers']);

const MESSAGE_OPENING =
  /(?:\b(?:message|reason|detail)\??:|new\s+\w*Error\(|\bfail\()\s*[`'"]((?:grok|codex|claude|cursor-agent|cursor)\b[^`'"]{0,40})/g;

function adapterSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : adapterSources(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

function isLogArgument(node: ts.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      ts.isCallExpression(parent) &&
      /(?:^|\.)(?:logger\.\w+|log)$/.test(parent.expression.getText())
    ) {
      return true;
    }
  }
  return false;
}

function stringsOf(path: string, skipLogs = false): string[] {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (skipLogs && isLogArgument(node)) {
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      found.push(node.text);
    } else if (ts.isTemplateExpression(node)) {
      found.push(
        node.head.text,
        ...node.templateSpans.map((s) => s.literal.text),
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function sentencesOf(value: unknown, key = ''): string[] {
  if (typeof value === 'string') {
    return /\s\S+\s/.test(value) ? [value] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry) => sentencesOf(entry, key));
  }
  if (
    value !== null &&
    typeof value === 'object' &&
    !(value instanceof RegExp)
  ) {
    return Object.entries(value).flatMap(([name, entry]) =>
      NOT_PROSE_KEYS.has(name) ? [] : sentencesOf(entry, name),
    );
  }
  return [];
}

function lowercaseNames(sentence: string): string[] {
  return sentence
    .split(/`[^`]*`/)
    .filter((part) => LOWERCASE_CLI_NAME.test(part))
    .map(() => sentence);
}

function lowercaseProductName(sentence: string): string[] {
  return sentence
    .split(/`[^`]*`/)
    .filter((part) => LOWERCASE_PRODUCT_NAME.test(part))
    .map(() => sentence);
}

const ADAPTERS = {
  claude: new ClaudeAdapter(),
  codex: new CodexAdapter(),
  grok: new GrokAdapter({ vocabularyStore: freshVocabularyStore() }),
  'cursor-agent': new CursorAcpAdapter({
    vocabularyStore: freshVocabularyStore(),
  }),
};

describe('the words every adapter publishes about its CLI', () => {
  it.each(Object.entries(ADAPTERS))(
    'names %s by its short name, never by its lowercase binary name',
    (_kind, adapter) => {
      const config = adapter.getConfig();
      expect(sentencesOf(config).flatMap(lowercaseNames)).toEqual([]);
    },
  );

  it.each(Object.entries(ADAPTERS))(
    'writes no (legacy) or Build suffix of %s into a sentence that is not its heading',
    (_kind, adapter) => {
      const config = adapter.getConfig();
      const { displayName } = config.identity;
      expect(
        sentencesOf({ ...config, identity: undefined }).filter(
          (sentence) =>
            /\(legacy\)/.test(sentence) ||
            sentence.includes(`use ${displayName}`),
        ),
      ).toEqual([]);
    },
  );

  it('opens a message built while a turn or a request runs with a capital CLI name', () => {
    const lowercase = adapterSources(__dirname).flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(MESSAGE_OPENING)]
        .filter(([, opening]) => LOWERCASE_CLI_NAME.test(opening ?? ''))
        .map(([opening]) => `${relative(__dirname, path)}: ${opening.trim()}`),
    );
    expect(lowercase).toEqual([]);
  });

  it.each(Object.entries(ADAPTERS))(
    'names the product Geniro, never geniro, in the sentences %s publishes',
    (_kind, adapter) => {
      expect(
        sentencesOf(adapter.getConfig()).flatMap(lowercaseProductName),
      ).toEqual([]);
    },
  );

  it('writes the product name with a capital in every sentence an adapter source declares outside a log line', () => {
    const lowercase = adapterSources(__dirname).flatMap((path) =>
      stringsOf(path, true)
        .filter((text) => /\s\S+\s/.test(text))
        .flatMap(lowercaseProductName)
        .map((sentence) => `${relative(__dirname, path)}: ${sentence}`),
    );
    expect(lowercase).toEqual([]);
  });

  it('names the CLI with a capital anywhere in a sentence a constants file declares', () => {
    const lowercase = adapterSources(__dirname)
      .filter((path) => path.endsWith('.const.ts'))
      .flatMap((path) =>
        stringsOf(path)
          .filter((text) => /\s\S+\s/.test(text))
          .flatMap(lowercaseNames)
          .map((sentence) => `${relative(__dirname, path)}: ${sentence}`),
      );
    expect(lowercase).toEqual([]);
  });
});
