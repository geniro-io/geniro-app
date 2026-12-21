import { describe, expect, it } from 'vitest';

import { checkArtifactMarkup } from './artifact-markup-check';

const rulesOf = (html: string): string[] =>
  checkArtifactMarkup(html).warnings.map((warning) => warning.rule);

describe('checkArtifactMarkup', () => {
  it('finds nothing on a page built only from components and plain content', () => {
    const page = [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Report</title>',
      '<script src="https://cdnjs.cloudflare.com/ajax/libs/echarts/6.1.0/echarts.min.js"></script></head><body>',
      '<g-header><h1>Release</h1><g-badge tone="warning">Waiting</g-badge><span>Version 3</span></g-header>',
      '<g-section><h2>Figures</h2><p>Two runs, <strong>one</strong> <a href="https://x.test">failed</a>.</p>',
      '<g-stats><g-stat label="Open" value="42" delta="+3" tone="bad"></g-stat></g-stats>',
      '<g-table matrix><table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table></g-table>',
      '<g-grid cols="3"><g-card class="g-highlight"><h3>Card</h3><ul><li>x</li></ul></g-card></g-grid>',
      '<g-kv><dl><dt>Owner</dt><dd>Platform</dd></dl></g-kv>',
      '<g-steps><g-step state="done" title="Build">ok</g-step></g-steps>',
      '<g-tabs><g-tab label="One">x</g-tab></g-tabs>',
      '<g-board><g-column title="Todo"><g-item>x</g-item></g-column></g-board>',
      '<g-chart height="200"><script type="application/json">{"series":[]}</script></g-chart>',
      '<g-figure><img src="/tmp/a.png" alt="a"><figcaption>a</figcaption></g-figure>',
      '<g-media><video controls src="/tmp/a.mp4"></video></g-media>',
      '<g-compare><g-option title="A" pick><dl><dt>Risk</dt><dd>low</dd></dl></g-option></g-compare>',
      '<g-choice name="pick" label="When"><option value="A">Now <small>why</small></option></g-choice>',
      '<g-field name="note" label="Note" type="textarea"></g-field>',
      '<g-row><g-button href="https://x.test">Open</g-button><g-button open="/tmp/x" variant="secondary">Folder</g-button></g-row>',
      '<g-code lang="ts">const a = 1 &lt; 2;</g-code><g-diagram>flowchart LR; a --&gt; b</g-diagram>',
      '<g-details summary="More"><p>x</p></g-details><g-callout tone="info"><b>Note</b><p>x</p></g-callout>',
      '<g-progress value="3" max="4" label="Checks"></g-progress></g-section></body></html>',
    ].join('\n');

    expect(checkArtifactMarkup(page)).toEqual({
      warnings: [],
      customBlocks: 0,
      customShare: 0,
    });
  });

  it.each([
    [
      'style-element',
      '<style>p { color: red }</style>',
      '<style> (16 chars)',
      'g-custom',
    ],
    [
      'stylesheet-link',
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css">',
      '<link rel="stylesheet"',
      'g-custom',
    ],
    [
      'style-attribute',
      '<p style="margin: 0">x</p>',
      '<p style="margin: 0">',
      'g-custom',
    ],
    ['class', '<p class="lede">x</p>', '<p class="lede">', 'g-custom'],
    [
      'inline-script',
      '<script>draw()</script>',
      '<script> (6 chars)',
      'g-custom',
    ],
    [
      'inline-handler',
      '<a href="#" onclick="go()">x</a>',
      '<a href="#" onclick="go()">',
      'g-custom',
    ],
    [
      'layout-container',
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr">x</div>',
      '<div style="display:grid;',
      '<g-grid cols="3">…</g-grid>',
    ],
    [
      'layout-container',
      '<div style="display:flex">x</div>',
      '<div style="display:flex">',
      '<g-row>',
    ],
    [
      'layout-container',
      '<header><h1>x</h1></header>',
      '<header>',
      '<g-header>',
    ],
    [
      'bare-table',
      '<table><tr><td>1</td></tr></table>',
      '<table>',
      '<g-table><table>',
    ],
    [
      'bare-image',
      '<img src="/tmp/a.png" alt="a">',
      '<img src="/tmp/a.png" alt="a">',
      '<g-figure>',
    ],
    [
      'bare-media',
      '<audio controls src="/tmp/a.mp3"></audio>',
      '<audio controls',
      '<g-media>',
    ],
    ['bare-list', '<dl><dt>a</dt><dd>b</dd></dl>', '<dl>', '<g-kv>'],
    [
      'drawing',
      '<svg viewBox="0 0 10 10"><rect width="5"></rect></svg>',
      '<svg viewBox="0 0 10 10">',
      '<g-diagram>',
    ],
    ['drawing', '<canvas id="c"></canvas>', '<canvas id="c">', '<g-chart>'],
    ['control', '<button>Go</button>', '<button>', '<g-button'],
    ['code-block', '<pre>x</pre>', '<pre>', '<g-code'],
    [
      'code-block',
      '<pre class="mermaid">flowchart LR; a</pre>',
      '<pre class="mermaid">',
      '<g-diagram>',
    ],
    [
      'disclosure',
      '<details><summary>a</summary>b</details>',
      '<details>',
      '<g-details',
    ],
    [
      'unknown-component',
      '<g-tabel></g-tabel>',
      '<g-tabel>',
      'did you mean <g-table>?',
    ],
    [
      'misplaced-component',
      '<g-grid><g-stat value="1"></g-stat></g-grid>',
      '<g-stat value="1">',
      '<g-stats>',
    ],
    ['outside-set', '<u>x</u>', '<u>', 'g-custom'],
  ])(
    'warns on %s with its line, the tag as written and what to write instead (%s)',
    (rule, markup, snippet, replacement) => {
      const { warnings } = checkArtifactMarkup(
        `<g-section>\n<p>a</p>\n${markup}</g-section>`,
      );

      expect(warnings[0]).toMatchObject({ rule, line: 3 });
      expect(warnings[0]!.snippet.startsWith(snippet)).toBe(true);
      expect(warnings[0]!.replacement).toContain(replacement);
    },
  );

  it('warns once per element, and once for a table, a list or a drawing whatever they hold', () => {
    expect(
      rulesOf(
        '<div style="color: red" class="x"><table><tr><td style="color:red">1</td></tr></table><svg><g><rect/></g></svg></div>',
      ),
    ).toEqual(['layout-container', 'bare-table', 'style-attribute', 'drawing']);
  });

  it('reads a tag inside a script, a comment or an attribute as text, not markup', () => {
    expect(
      rulesOf(
        '<!-- <div> --><g-chart><script type="application/json">{"a":"<table>"}</script></g-chart><p title="<div>">x</p>',
      ),
    ).toEqual([]);
  });

  it('leaves a g-custom block unchecked, and counts it with its share of the page', () => {
    const custom =
      '<g-custom label="Calculator"><style>.x{color:red}</style><div class="x" style="display:flex"><svg></svg><script>go()</script></div></g-custom>';
    const report = checkArtifactMarkup(
      `<body><g-section><p>${'a'.repeat(custom.length)}</p></g-section>${custom}</body>`,
    );

    expect(report.warnings).toEqual([]);
    expect(report.customBlocks).toBe(1);
    expect(report.customShare).toBeGreaterThan(0.4);
    expect(report.customShare).toBeLessThan(0.6);
  });

  it('cuts a long start tag to one short line', () => {
    const { warnings } = checkArtifactMarkup(
      `<p style="\n  margin: 0;\n  ${'padding: 1px; '.repeat(20)}">x</p>`,
    );

    expect(warnings[0]!.snippet).not.toContain('\n');
    expect(warnings[0]!.snippet.length).toBeLessThanOrEqual(90);
    expect(warnings[0]!.snippet.endsWith('…')).toBe(true);
  });
});
