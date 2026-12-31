import { describe, expect, it } from 'vitest';

import {
  bareUrl,
  briefParts,
  plainMarkdownText,
  plainPreview,
} from './brief-text';

describe('plainMarkdownText', () => {
  it('removes paired emphasis, code, heading and quote markers, keeping the words', () => {
    expect(
      plainMarkdownText(
        '## Task\n⚠️ **DO NOT PARK A QUESTION.** Read `call-broker.ts` and _then_ *answer*.\n> quoted',
      ),
    ).toBe(
      'Task\n⚠️ DO NOT PARK A QUESTION. Read call-broker.ts and then answer.\nquoted',
    );
  });

  it('keeps a link’s text and drops its target', () => {
    expect(
      plainMarkdownText(
        'See [CI-784](https://linear.app/x/issue/CI-784) first',
      ),
    ).toBe('See CI-784 first');
  });

  it('leaves unpaired markers and identifiers alone', () => {
    expect(
      plainMarkdownText('Match src/**/*.ts in snake_case_name, 2 * 3'),
    ).toBe('Match src/**/*.ts in snake_case_name, 2 * 3');
    expect(
      plainMarkdownText(
        'Update src/**/*.ts and test/**/*.spec.ts, then __init__.py',
      ),
    ).toBe('Update src/**/*.ts and test/**/*.spec.ts, then __init__.py');
    expect(plainMarkdownText('edit __init__ now; if __name__ ==')).toBe(
      'edit __init__ now; if __name__ ==',
    );
    expect(plainMarkdownText('«**не трогать**» и **x**—y')).toBe(
      '«не трогать» и x—y',
    );
    // Code spans keep their contents exactly, markers and all.
    expect(plainMarkdownText('Run `__main__` with `**/*.ts`')).toBe(
      'Run __main__ with **/*.ts',
    );
  });
});

describe('plainMarkdownText — code fences', () => {
  it('drops the opening and the closing fence, with or without a language, and keeps the code lines', () => {
    expect(plainMarkdownText('Run:\n```sh\npnpm test\n```\nthen stop')).toBe(
      'Run:\npnpm test\nthen stop',
    );
    expect(plainMarkdownText('```\nls -la\n```')).toBe('ls -la');
    expect(plainMarkdownText('~~~\nls -la\n~~~')).toBe('ls -la');
    expect(plainMarkdownText('  ```json\n{"a": 1}\n  ```')).toBe('{"a": 1}');
  });

  it('closes a fence only with a marker as long as its own and nothing after it', () => {
    expect(plainMarkdownText('````md\n```sh\nx\n```\n````\nafter')).toBe(
      '```sh\nx\n```\nafter',
    );
  });

  it('reads three backticks around words on one line as inline code, not as a fence', () => {
    expect(plainMarkdownText('Run ```npm test``` first')).toBe(
      'Run npm test first',
    );
    expect(plainMarkdownText('```npm test```')).toBe('npm test');
    expect(plainMarkdownText('`` a `b` c ``')).toBe('a `b` c');
  });

  it('keeps what follows a fence that was never closed as code', () => {
    expect(plainMarkdownText('```sh\nnpm i\n**not bold**')).toBe(
      'npm i\n**not bold**',
    );
  });
});

describe('plainPreview — the sidebar row', () => {
  it('removes the marks of a bold phrase that holds code, and leaves marks inside code', () => {
    expect(
      plainPreview('**#1381 merged into `develop`.** The next beta has it.'),
    ).toBe('#1381 merged into develop. The next beta has it.');
    expect(
      plainPreview('`a`**b**, *it `q`* and `**x**` in `src/**/*.ts`'),
    ).toBe('ab, it q and **x** in src/**/*.ts');
  });

  it('reads as one plain line: no bold markers, bullets or image syntax', () => {
    // The row printed the raw message and let CSS collapse it.
    expect(
      plainPreview(
        "**Google Docs read:**\n\n- **Read:** Sagar's doc\n- **Not found:** the bug-bash doc",
      ),
    ).toBe("Google Docs read: Read: Sagar's doc Not found: the bug-bash doc");
    expect(
      plainPreview('Here is the icon: ![the app icon](apps/ui/icon.png) done'),
    ).toBe('Here is the icon: the app icon done');
  });
});

describe('plainPreview — links an agent writes to files and pull requests', () => {
  it('keeps only the label of a link whose path has spaces, bare or in angle brackets', () => {
    expect(
      plainPreview(
        'Report: [Release report](/Users/me/Library/Application Support/Geniro/worktrees/a/release report.md) is ready',
      ),
    ).toBe('Report: Release report is ready');
    expect(
      plainPreview(
        'See [Release report](</Users/me/Library/Application Support/a/report.md>) now',
      ),
    ).toBe('See Release report now');
  });

  it('keeps only the label when the preview was cut inside the link', () => {
    expect(
      plainPreview('Done. [Release report](/var/folders/ab/T/release-rep'),
    ).toBe('Done. Release report');
    expect(plainPreview('Look: ![the app icon](/Users/me/Library/App')).toBe(
      'Look: the app icon',
    );
  });

  it('handles a title, balanced parentheses, a prefix and several links in a line', () => {
    expect(
      plainPreview(
        '[a](https://x.dev/a "Title here") and [PR](https://en.wikipedia.org/wiki/Foo_(bar)) and [log](open:/tmp/a.log)',
      ),
    ).toBe('a and PR and log');
  });

  it('names a link with no label by its file, or by its address when it is a web link', () => {
    expect(plainPreview('[](/Users/me/a.md)')).toBe('a.md');
    expect(plainPreview('[](</Users/me/release%20report.md>)')).toBe(
      'release report.md',
    );
    expect(plainPreview('[](https://example.com/pull/7)')).toBe(
      'https://example.com/pull/7',
    );
    expect(
      plainPreview('See [](docs/readme.md "Readme") and [guide](docs/g.md)'),
    ).toBe('See readme.md and guide');
    expect(plainPreview('![](assets/logo.png)')).toBe('logo.png');
  });

  it('reads a long message with a heading, a list, a fence and links as plain words', () => {
    const message = [
      '## Release 4.2',
      '',
      '- [Release report](/tmp/release report.md)',
      '- [PR #752](https://github.com/geniro-io/geniro-app/pull/752)',
      '',
      '```bash',
      'pnpm test',
      '```',
    ].join('\n');
    expect(plainPreview(message)).toBe(
      'Release 4.2 Release report PR #752 pnpm test',
    );
  });
});

describe('briefParts', () => {
  it('states the first line and keeps the rest without blank ends', () => {
    expect(
      briefParts('\n**Implement CI-784** — finish it\n\nhttps://x.dev/a\n\n'),
    ).toEqual({
      title: 'Implement CI-784 — finish it',
      rest: ['https://x.dev/a'],
    });
  });
});

describe('bareUrl', () => {
  it('reads a line that is only a web link, and nothing else', () => {
    expect(bareUrl('https://linear.app/x/issue/CI-784')?.host).toBe(
      'linear.app',
    );
    expect(bareUrl('see https://linear.app/x')).toBeNull();
    expect(bareUrl('file:///etc/passwd')).toBeNull();
    expect(bareUrl('javascript:alert(1)')).toBeNull();
    // Shaped like a link and not parseable as one.
    expect(bareUrl('https://[')).toBeNull();
  });
});
