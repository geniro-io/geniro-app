import ts from 'typescript';
import type { Plugin } from 'vite';

/** The same words `hostText` replaces, in `src/renderer/remote/host-name.ts`. */
const NAMES_A_MAC = /\b(?:your|this|the) Mac\b/i;
const HOST_NAME_MODULE = /\/renderer\/remote\/host-name\.ts$/;

/**
 * Lets one renderer serve a Mac and a machine without a window: every copy that
 * says "your Mac" is read through `hostText`, which names the machine on that
 * machine's page and changes nothing on a Mac's. Done here rather than at some
 * eighty call sites, so copy is written plainly and none is forgotten.
 */
export function hostTextPlugin(): Plugin {
  return {
    name: 'geniro:host-text',
    enforce: 'pre',
    transform(code, id) {
      const path = id.split('?')[0] ?? id;
      if (
        !/\/src\/renderer\/.*\.tsx?$/.test(path) ||
        HOST_NAME_MODULE.test(path) ||
        !NAMES_A_MAC.test(code)
      ) {
        return null;
      }
      const next = throughHostText(code, path);
      return next === null ? null : { code: next, map: null };
    },
  };
}

/** The module with its copy wrapped, or null when none of it names a Mac. */
export function throughHostText(code: string, path: string): string | null {
  const source = ts.createSourceFile(
    path,
    code,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const edits: { start: number; end: number; text: string }[] = [];
  const visit = (node: ts.Node): void => {
    const text = node.getText(source);
    if (!NAMES_A_MAC.test(text) || ts.isTypeNode(node)) {
      return;
    }
    if (ts.isJsxText(node)) {
      edits.push({
        start: node.pos,
        end: node.end,
        text: wrappedJsxText(code.slice(node.pos, node.end)),
      });
      return;
    }
    if (ts.isStringLiteral(node) || ts.isTemplateLiteral(node)) {
      if (isName(node)) {
        return;
      }
      const call = `hostText(${text})`;
      edits.push({
        start: node.getStart(source),
        end: node.end,
        text: ts.isJsxAttribute(node.parent) ? `{${call}}` : call,
      });
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (edits.length === 0) {
    return null;
  }
  let next = code;
  for (const { start, end, text } of edits.toReversed()) {
    next = next.slice(0, start) + text + next.slice(end);
  }
  return `import { hostText } from '/remote/host-name.ts';${next}`;
}

/** JSX drops a line break and its indent, and joins what is left with one space. */
function wrappedJsxText(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const text = lines
    .map((line, at) => {
      const from = at === 0 ? line : line.trimStart();
      return at === lines.length - 1 ? from : from.trimEnd();
    })
    .filter((line) => line !== '')
    .join(' ');
  return `{hostText(${JSON.stringify(unescapeEntities(text))})}`;
}

function unescapeEntities(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&nbsp;', '\u00a0')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** A key, a module's path or a tag: text the program reads, not the user. */
function isName(node: ts.Node): boolean {
  const { parent } = node;
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isTaggedTemplateExpression(parent) ||
    (ts.isPropertyAssignment(parent) && parent.name === node)
  );
}
