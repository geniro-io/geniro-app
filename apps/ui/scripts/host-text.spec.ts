import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { throughHostText } from './host-text';

/** What the module's default export returns, once built the way the renderer is. */
function run(code: string): unknown {
  const wrapped = throughHostText(code, '/src/renderer/x.tsx') ?? code;
  const { outputText } = ts.transpileModule(
    wrapped.replace(/^import \{ hostText \} from '[^']*';/, ''),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ESNext,
      },
    },
  );
  const exports: { default?: unknown } = {};
  new Function('exports', 'hostText', 'React', outputText)(
    exports,
    (text: string) => text.replace(/(?:your|this|the) Mac/gi, 'box'),
    {
      createElement: (
        _tag: string,
        props: unknown,
        ...children: unknown[]
      ) => ({
        props,
        children: children.flat(),
      }),
    },
  );
  return exports.default;
}

describe('throughHostText', () => {
  it('names the machine in strings, templates and attributes', () => {
    expect(
      run("export default ['Sign in on your Mac.', `${1} on this Mac`];"),
    ).toEqual(['Sign in on box.', '1 on box']);
    expect(run('export default <a title="Open on your Mac" />;')).toMatchObject(
      {
        props: { title: 'Open on box' },
      },
    );
  });

  it('keeps the words and the spaces of text in the page', () => {
    const page = run(
      'export default <p>Change it <b>now</b> on your Mac, then\n   come &amp; see Geniro&rsquo;s {1} here</p>;',
    ) as { children: unknown[] };
    expect(
      page.children.map((child) => (typeof child === 'object' ? '<b>' : child)),
    ).toEqual(['Change it ', '<b>', ' on box, then come & see Geniro’s ', 1, ' here']);
  });

  it('leaves types, keys and modules without such copy alone', () => {
    expect(
      throughHostText("type A = 'your Mac'; export const a = 1;", '/a.ts'),
    ).toBeNull();
    expect(
      throughHostText("export const a = { 'your Mac': 1 };", '/a.ts'),
    ).toBeNull();
    expect(throughHostText('// your Mac', '/a.ts')).toBeNull();
  });
});
