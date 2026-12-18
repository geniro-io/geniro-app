// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LateResultDivider, lateResultSentence } from './late-result-divider';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('lateResultSentence', () => {
  it('names one tool, prefixing a Geniro tool and leaving a namespace call as written', () => {
    expect(lateResultSentence(['call_agent']).text).toBe(
      'The agent continued with the result of geniro.call_agent',
    );
    expect(lateResultSentence(['sh.run']).text).toBe(
      'The agent continued with the result of sh.run',
    );
  });

  it('names every tool of several results', () => {
    expect(lateResultSentence(['a', 'b']).text).toBe(
      'The agent continued with the results of geniro.a and geniro.b',
    );
    expect(lateResultSentence(['a', 'b', 'c']).text).toBe(
      'The agent continued with the results of geniro.a, geniro.b and geniro.c',
    );
  });

  it('cuts a long tool name in the line and keeps it whole in the title', () => {
    const long = 'x'.repeat(90);
    const { text, title } = lateResultSentence([long, 'short']);

    expect(text).toContain(`geniro.${'x'.repeat(32)}…`);
    expect(text).not.toContain('x'.repeat(33));
    expect(text.endsWith('and geniro.short')).toBe(true);
    expect(title).toBe(
      `The agent continued with the results of geniro.${long} and geniro.short`,
    );
  });

  it('says a script result when no tool is named', () => {
    expect(lateResultSentence([])).toEqual({
      text: 'The agent continued with a script result',
      title: 'The agent continued with a script result',
    });
  });
});

describe('LateResultDivider', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('is the shared transcript divider with one line that gives way and a tooltip', () => {
    act(() => root.render(<LateResultDivider tools={['call_agent']} />));

    const divider = container.querySelector(
      '[data-slot="late-result-divider"]',
    );
    expect(divider?.className).toContain('whitespace-nowrap');
    expect(divider?.querySelectorAll('span[aria-hidden]')).toHaveLength(2);
    const line = divider?.querySelector('[data-slot="row-text"]');
    expect(line?.className).toContain('truncate');
    expect(line?.className).toContain('min-w-0');
    expect(line?.getAttribute('title')).toBe(
      'The agent continued with the result of geniro.call_agent',
    );
  });
});
