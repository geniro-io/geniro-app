import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { expect, it } from 'vitest';

import * as standIn from './electron';

const SRC = resolve(import.meta.dirname, '..');
/** What is not on a server: npm packages that load Electron or a library built for a Mac's window. */
const NEEDS_THE_APP = /^electron\/|^@electron\/|^electron-|^node-pty$/;

interface Import {
  from: string;
  module: string;
  /** Null takes the whole module. */
  names: string[] | null;
}

/** The imports that are left once the types are gone. */
function importsOf(file: string): Import[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: Import[] = [];
  const add = (module: ts.Node | undefined, names: string[] | null): void => {
    if (module !== undefined && ts.isStringLiteralLike(module)) {
      found.push({ from: relative(SRC, file), module: module.text, names });
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      if (clause === undefined) {
        add(node.moduleSpecifier, null);
      } else if (
        clause.phaseModifier !== ts.SyntaxKind.TypeKeyword &&
        (bindings === undefined || !ts.isNamedImports(bindings))
      ) {
        add(node.moduleSpecifier, null);
      } else if (
        clause.phaseModifier !== ts.SyntaxKind.TypeKeyword &&
        bindings !== undefined &&
        ts.isNamedImports(bindings)
      ) {
        const names = bindings.elements
          .filter((element) => !element.isTypeOnly)
          .map(({ propertyName, name }) => (propertyName ?? name).text);
        if (names.length > 0 || clause.name !== undefined) {
          add(node.moduleSpecifier, clause.name === undefined ? names : null);
        }
      }
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      add(node.moduleSpecifier, null);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText(source) === 'require')
    ) {
      add(node.arguments[0], null);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function fileOf(from: string, module: string): string | null {
  const base = resolve(dirname(join(SRC, from)), module);
  return (
    [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), base].find((path) =>
      existsSync(path),
    ) ?? null
  );
}

/** Every import reached from the entry point of Geniro without a window. */
function reached(): Import[] {
  const seen = new Set<string>();
  const imports: Import[] = [];
  const queue = [join(SRC, 'server/index.ts')];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file) || !/\.tsx?$/.test(file)) {
      continue;
    }
    seen.add(file);
    for (const found of importsOf(file)) {
      imports.push(found);
      if (found.module.startsWith('.')) {
        const next = fileOf(found.from, found.module);
        if (next === null) {
          throw new Error(`${found.from} imports ${found.module}, not found`);
        }
        queue.push(next);
      }
    }
  }
  return imports;
}

it('reaches nothing of Electron from the server but what its stand-in has', () => {
  const imports = reached();
  const ofElectron = imports.filter(({ module }) => module === 'electron');

  expect(imports.length).toBeGreaterThan(300);
  expect(ofElectron.length).toBeGreaterThan(3);
  expect(
    ofElectron.filter(
      ({ names }) => names === null || names.some((name) => !(name in standIn)),
    ),
  ).toEqual([]);
  expect(imports.filter(({ module }) => NEEDS_THE_APP.test(module))).toEqual(
    [],
  );
});
