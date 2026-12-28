import { describe, expect, it } from 'vitest';

import {
  MAX_ARTIFACT_ID_LENGTH,
  MAX_ARTIFACT_TITLE_LENGTH,
} from '../../../agents/chat.types';
import {
  artifactPreviewResultText,
  hostArtifactResultText,
  MAX_RECEIPT_WARNINGS,
  readHostArtifact,
  readShareRequested,
} from './show-artifact.reader';

const PAGE = '<!doctype html><title>x</title><p>hello';

function readPage(args: Record<string, unknown>) {
  const read = readHostArtifact(args);
  return read.ok && 'html' in read.artifact ? read.artifact : null;
}

function readPatch(args: Record<string, unknown>) {
  const read = readHostArtifact(args);
  return read.ok && 'patch' in read.artifact ? read.artifact : null;
}

function refusal(args: Record<string, unknown>): string {
  const read = readHostArtifact(args);
  return read.ok ? '' : read.reason;
}

describe('readHostArtifact', () => {
  it('reads a title and a document', () => {
    expect(readPage({ title: 'Migration plan', html: PAGE })).toEqual({
      title: 'Migration plan',
      html: PAGE,
    });
  });

  it('accepts `content` as a synonym for `html`', () => {
    expect(readPage({ title: 'x', content: PAGE })?.html).toBe(PAGE);
  });

  it('refuses a document with no title — a rail row needs a heading', () => {
    expect(readPage({ html: PAGE })).toBeNull();
  });

  it('refuses a title with no document', () => {
    expect(readPage({ title: 'Just a name' })).toBeNull();
  });

  it('refuses a document that is only whitespace', () => {
    expect(readPage({ title: 'x', html: '   \n  ' })).toBeNull();
  });

  it('keeps the document WHOLE rather than trimming it to a cap', () => {
    // The byte ceiling refuses rather than truncates, so nothing here may cut a
    // document short: half an HTML file renders as its own broken source. This
    // fails if a `.slice(...)` is ever added to the html path.
    const long = `${PAGE}${'<p>x</p>'.repeat(50_000)}`;
    expect(readPage({ title: 'x', html: long })?.html).toBe(long);
  });

  it('strips the blank lines a model wraps a document in', () => {
    expect(readPage({ title: 'x', html: `\n\n${PAGE}\n\n` })?.html).toBe(PAGE);
  });

  describe('artifact_id', () => {
    it('is absent when the caller named none, so the store mints one', () => {
      expect(readPage({ title: 'x', html: PAGE })).not.toHaveProperty('id');
    });

    it('passes a slug through unchanged', () => {
      expect(
        readPage({ title: 'x', html: PAGE, artifact_id: 'plan-v2' })?.id,
      ).toBe('plan-v2');
    });

    it('normalizes the near-misses a model actually writes', () => {
      for (const written of [
        'Migration Plan',
        'migration_plan',
        '  migration plan  ',
      ]) {
        expect(
          readPage({ title: 'x', html: PAGE, artifact_id: written })?.id,
        ).toBe('migration-plan');
      }
    });

    it('normalizes stably, which is what makes a revision land on the same page', () => {
      const once = readPage({
        title: 'x',
        html: PAGE,
        artifact_id: 'My Plan!',
      })?.id;
      const twice = readPage({
        title: 'x',
        html: PAGE,
        artifact_id: 'My Plan!',
      })?.id;
      expect(once).toBe(twice);
      expect(once).toBe('my-plan');
    });

    it('accepts `id` as a synonym', () => {
      expect(readPage({ title: 'x', html: PAGE, id: 'plan' })?.id).toBe('plan');
    });

    it('cannot produce a path separator or a traversal segment', () => {
      for (const hostile of ['../../etc/passwd', 'a/b', '..', './x', 'C:\\x']) {
        const id = readPage({
          title: 'x',
          html: PAGE,
          artifact_id: hostile,
        })?.id;
        expect(id === undefined || /^[a-z0-9][a-z0-9-]*$/.test(id)).toBe(true);
        expect(id ?? '').not.toContain('/');
        expect(id ?? '').not.toContain('\\');
        expect(id).not.toBe('..');
      }
    });

    it('drops an id that normalizes to nothing rather than inventing one', () => {
      expect(
        readPage({ title: 'x', html: PAGE, artifact_id: '!!!' }),
      ).not.toHaveProperty('id');
    });

    it('caps the length, and never ends on the separator the slice exposes', () => {
      const id = readPage({
        title: 'x',
        html: PAGE,
        artifact_id: `${'a'.repeat(MAX_ARTIFACT_ID_LENGTH)} tail`,
      })?.id;
      expect(id).toBe('a'.repeat(MAX_ARTIFACT_ID_LENGTH));
      expect(id?.endsWith('-')).toBe(false);
    });
  });

  it('caps the title', () => {
    const title = readPage({
      title: 'T'.repeat(MAX_ARTIFACT_TITLE_LENGTH + 40),
      html: PAGE,
    })?.title;
    expect(title).toHaveLength(MAX_ARTIFACT_TITLE_LENGTH);
  });

  it('reads the kind of page the agent names, and ignores one it does not know', () => {
    expect(
      readPage({ title: 'x', html: PAGE, kind: ' Acceptance ' })?.kind,
    ).toBe('acceptance');
    expect(
      readPage({ title: 'x', html: PAGE, kind: 'memo' }),
    ).not.toHaveProperty('kind');
    expect(readPage({ title: 'x', html: PAGE })).not.toHaveProperty('kind');
  });

  it('leaves an absent summary absent rather than inventing one', () => {
    expect(readPage({ title: 'x', html: PAGE })).not.toHaveProperty('summary');
  });

  it('does not throw on any shape a model could send', () => {
    for (const args of [
      {},
      { title: 5, html: 7 },
      { title: null, html: [] },
      { html: { nested: true }, title: 'x' },
      { title: 'x', html: PAGE, artifact_id: 42 },
      { title: 'x', html: PAGE, summary: {} },
    ] as Record<string, unknown>[]) {
      expect(() => readHostArtifact(args)).not.toThrow();
    }
  });
});

describe('readHostArtifact with edits', () => {
  const edit = { old_string: 'hello', new_string: 'goodbye' };
  const call = (extra: Record<string, unknown> = {}) => ({
    title: 'Plan',
    artifact_id: 'plan',
    base_version: 2,
    edits: [edit],
    ...extra,
  });

  it('reads edits against a base version in place of a document', () => {
    expect(readPatch(call())).toEqual({
      title: 'Plan',
      id: 'plan',
      patch: {
        baseVersion: 2,
        edits: [
          { oldString: 'hello', newString: 'goodbye', replaceAll: false },
        ],
      },
    });
  });

  it('keeps old_string and new_string exactly as written, whitespace included', () => {
    const exact = { old_string: '  <p>a</p>\n', new_string: '\t<p>b</p>' };
    expect(readPatch(call({ edits: [exact] }))?.patch.edits[0]).toEqual({
      oldString: '  <p>a</p>\n',
      newString: '\t<p>b</p>',
      replaceAll: false,
    });
  });

  it('reads replace_all, and a base version a model sent as text', () => {
    const patch = readPatch(
      call({ base_version: '3', edits: [{ ...edit, replace_all: true }] }),
    )?.patch;
    expect(patch?.baseVersion).toBe(3);
    expect(patch?.edits[0]?.replaceAll).toBe(true);
  });

  it('refuses html and edits together', () => {
    expect(refusal(call({ html: PAGE }))).toContain('not both');
  });

  it('refuses edits that name no page to change', () => {
    expect(refusal(call({ artifact_id: undefined }))).toContain('artifact_id');
  });

  it('refuses edits with no usable base version', () => {
    for (const baseVersion of [undefined, 0, -1, 1.5, 'latest']) {
      expect(refusal(call({ base_version: baseVersion }))).toContain(
        'base_version',
      );
    }
  });

  it('refuses an empty or malformed edit list', () => {
    for (const edits of [[], 'hello', { old_string: 'a' }]) {
      expect(refusal(call({ edits }))).toContain("'edits' must be a list");
    }
  });

  it('names the edit it refuses, counting from one', () => {
    expect(
      refusal(call({ edits: [edit, { old_string: '', new_string: 'x' }] })),
    ).toMatch(/^edit 2: old_string is empty/);
    expect(
      refusal(call({ edits: [{ old_string: 'same', new_string: 'same' }] })),
    ).toMatch(/^edit 1: .*changes nothing/);
    expect(refusal(call({ edits: [edit, 'text'] }))).toMatch(/^edit 2: /);
    expect(
      refusal(call({ edits: [{ old_string: 'a', new_string: 5 }] })),
    ).toMatch(/^edit 1: old_string and new_string must both be text/);
  });

  it('reads edits sent with no title, or a blank one, as keeping the page’s own', () => {
    for (const title of [undefined, '   ']) {
      const read = readPatch(call({ title }));
      expect(read?.id).toBe('plan');
      expect(read).not.toHaveProperty('title');
    }
  });
});

describe('hostArtifactResultText', () => {
  it('teaches the agent the id it must reuse to revise a first publish', () => {
    const text = hostArtifactResultText({
      status: 'published',
      artifactId: 'plan',
      version: 1,
      title: 'Plan',
    });
    expect(text).toContain('plan');
    expect(text).toContain('revise');
  });

  it('names the version every publish lands as, so the next edits know their base', () => {
    expect(
      hostArtifactResultText({
        status: 'published',
        artifactId: 'plan',
        version: 1,
        title: 'Plan',
      }),
    ).toContain('version 1');
    expect(
      hostArtifactResultText({
        status: 'published',
        artifactId: 'plan',
        version: 3,
        title: 'Plan',
      }),
    ).toContain('base_version 3');
  });

  it('carries the reason a publish was refused', () => {
    expect(
      hostArtifactResultText({
        status: 'rejected',
        reason: 'the page is over the 512KB limit',
      }),
    ).toContain('512KB');
  });

  it('tells an agent with no panel to fall back to its reply', () => {
    const text = hostArtifactResultText({
      status: 'unavailable',
      reason: 'no turn is running that could show it',
    });
    expect(text).toContain('no turn is running that could show it');
    expect(text).toContain('reply');
  });

  it('never echoes the document back into the model’s window', () => {
    // The whole point of a host-drawn page is that it does not re-enter the
    // conversation. This goes red if a receipt is ever built from the html.
    for (const outcome of [
      { status: 'published', artifactId: 'plan', version: 1, title: 'Plan' },
      { status: 'published', artifactId: 'plan', version: 2, title: 'Plan' },
      { status: 'rejected', reason: 'too large' },
      { status: 'unavailable', reason: 'nowhere to draw' },
    ] as const) {
      expect(hostArtifactResultText(outcome)).not.toContain('<');
    }
  });
});

describe('artifactPreviewResultText for a page that never finished drawing', () => {
  const shot = (scanned: boolean) => ({
    theme: 'light' as const,
    png: 'bGlnaHQ=',
    height: 640,
    clipped: false,
    findings: [],
    more: 0,
    unscored: { count: 0, examples: [] },
    unsettled: {
      waitedFor: [
        'These libraries had not loaded: https://cdn.jsdelivr.net/npm/x.js.',
        "The page's height had not held still long enough to count as drawn (57 changes, last 640 px).",
      ],
      scanned,
    },
  });
  const text = (scanned: boolean): string =>
    artifactPreviewResultText(
      {
        status: 'previewed',
        page: { artifactId: 'busy', title: 'Busy', kind: null, markup: null },
        shots: [shot(scanned)],
      },
      ['/attachments/run-1/shot-1.png'],
    );

  it('says the picture was taken early and names what was observed', () => {
    expect(text(true)).toContain('before the preview finished');
    expect(text(true)).toContain('https://cdn.jsdelivr.net/npm/x.js');
    expect(text(true)).toContain('57 changes');
  });

  it('claims no contrast result for a picture whose texts were never scanned', () => {
    expect(text(false)).not.toContain('No text reads below');
    expect(text(false)).toContain('not checked');
  });

  it('counts the pictures, not the windows, since a theme may be drawn twice', () => {
    const settled = artifactPreviewResultText(
      {
        status: 'previewed',
        page: { artifactId: 'busy', title: 'Busy', kind: null, markup: null },
        shots: [{ ...shot(true), unsettled: undefined }],
      },
      ['/attachments/run-1/shot-1.png'],
    );
    for (const receipt of [text(true), text(false), settled]) {
      expect(receipt).not.toContain('once per theme');
      expect(receipt).toContain('one picture of each theme is attached');
    }
  });

  it('tells an agent a taller page was cut, and what grows with the preview', () => {
    const receipt = artifactPreviewResultText(
      {
        status: 'previewed',
        page: { artifactId: 'busy', title: 'Busy', kind: null, markup: null },
        shots: [
          { ...shot(true), unsettled: undefined, height: 2400, clipped: true },
        ],
      },
      ['/attachments/run-1/shot-1.png'],
    );

    expect(receipt).toContain(
      'The picture shows the first 2400px of a taller page.',
    );
    expect(receipt).toContain(
      'A block sized by 100vh or height:100% grows with the preview',
    );
    expect(receipt).toContain('give it a height of its own');
  });

  it('claims neither applied theme colours nor a whole page for what it did not see finish', () => {
    for (const scanned of [true, false]) {
      expect(text(scanned)).not.toContain('theme colours applied');
      expect(text(scanned)).not.toContain('still changing or loading');
    }
    expect(text(true)).toContain('No text in what was drawn reads below');
  });
});

describe('readShareRequested', () => {
  it('counts only a literal yes as a request to share', () => {
    expect(readShareRequested({ share: true })).toBe(true);
    expect(readShareRequested({ share: 'true' })).toBe(true);
    for (const share of [false, 'yes', 1, null, undefined]) {
      expect(readShareRequested({ share })).toBe(false);
    }
  });
});

describe('hostArtifactResultText with a share', () => {
  const published = {
    status: 'published',
    artifactId: 'report',
    version: 1,
    title: 'Report',
  } as const;

  it('adds the link on its own line under the receipt', () => {
    expect(
      hostArtifactResultText(published, {
        kind: 'shared',
        url: 'https://x.example/a/index.html#k=KEY',
      }),
    ).toMatch(
      /artifact_id: report, version 1\)[^\n]*\nShared link: https:\/\/x\.example\/a\/index\.html#k=KEY$/,
    );
  });

  it('says why nothing was shared', () => {
    expect(
      hostArtifactResultText(published, {
        kind: 'not-shared',
        reason: 'the switch is off',
      }),
    ).toContain('\nNot shared: the switch is off.');
  });

  it('tells the agent a share waiting on sign-in will come to it, and not to retry', () => {
    const text = hostArtifactResultText(published, {
      kind: 'awaiting-sign-in',
      label: 'Google Cloud',
    });
    expect(text).toContain(
      '\nNot shared yet — the user has been asked to sign in to Google Cloud.',
    );
    expect(text).toContain('do not call show_artifact again to retry');
    expect(text).not.toContain('Shared link:');
  });
});

describe('hostArtifactResultText — the markup check', () => {
  const warning = (line: number) => ({
    line,
    snippet: `<div class="row-${line}">`,
    rule: 'layout-container' as const,
    replacement: '<g-section>, <g-card> or <g-grid>, by what it holds',
  });
  const published = (markup: object) =>
    hostArtifactResultText({
      status: 'published',
      artifactId: 'report-x',
      version: 3,
      title: 'Report',
      markup: {
        warnings: [],
        customBlocks: 0,
        customShare: 0,
        previousVersion: 2,
        carried: [],
        ...markup,
      },
    });

  it('opens with the warnings, each with its line, tag and replacement, before the publish line', () => {
    const text = published({
      warnings: [
        warning(14),
        {
          line: 31,
          snippet: '<table>',
          rule: 'bare-table',
          replacement: '<g-table><table>…</table></g-table>',
        },
      ],
      carried: [1],
    });
    const lines = text.split('\n');

    expect(lines[0]).toBe(
      'Published with 2 warnings — this page is not finished until they are fixed (artifact_id: report-x, version 3).',
    );
    expect(lines[1]).toBe(
      '1. line 14  <div class="row-14">  → <g-section>, <g-card> or <g-grid>, by what it holds',
    );
    expect(lines[2]).toBe(
      '2. line 31  <table>  → <g-table><table>…</table></g-table>',
    );
    expect(lines[3]).toBe(
      'Still open from version 2: 1. Fix them with edits (base_version 3).',
    );
    expect(lines[4]).toMatch(/^Artifact report-x updated to version 3/);
  });

  it(`lists at most ${MAX_RECEIPT_WARNINGS} and counts the rest, the carried ones past the cap too`, () => {
    const many = Array.from({ length: MAX_RECEIPT_WARNINGS + 5 }, (_, i) =>
      warning(i + 1),
    );
    const text = published({ warnings: many, carried: [1, 2, 22, 23] });

    expect(text).toContain(
      `${MAX_RECEIPT_WARNINGS}. line ${MAX_RECEIPT_WARNINGS} `,
    );
    expect(text).not.toContain(`${MAX_RECEIPT_WARNINGS + 1}. line`);
    expect(text).toContain(
      '…and 5 more, the same kinds of markup further down the page.',
    );
    expect(text).toContain('Still open from version 2: 1, 2, 2 more.');
  });

  it('says nothing of the check on a clean page, and counts g-custom blocks and their share', () => {
    expect(published({})).toBe(
      'Artifact report-x updated to version 3 and shown to the user. Edits to it next take base_version 3.',
    );
    expect(
      published({ customBlocks: 2, customShare: 0.354 }).split('\n')[0],
    ).toBe(
      '2 <g-custom> blocks hold 35% of the page — keep <g-custom> for what no component expresses.',
    );
  });

  it('names no carried warnings on the first version of the format', () => {
    expect(
      published({ warnings: [warning(1)], previousVersion: null }),
    ).toContain('\nFix them with edits (base_version 3).');
  });
});
