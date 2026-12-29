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
    expect(lateResultSentence(['call_agent'])).toEqual({
      text: 'The agent went on with the result',
      title: 'The agent went on with the result of geniro.call_agent',
    });
    expect(lateResultSentence(['sh.run']).title).toBe(
      'The agent went on with the result of sh.run',
    );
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
      'The agent went on with the result of geniro.call_agent',
    );
  });
});
