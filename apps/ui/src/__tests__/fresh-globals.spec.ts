// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startOnFreshGlobals } from './fresh-globals';

const LEFT_BEHIND = 'geniroSpecLeftBehind';

describe('the globals a spec file starts on', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops a frame the file before it was still waiting for', async () => {
    const frame = vi.fn();
    window.requestAnimationFrame(frame);

    await startOnFreshGlobals();
    await new Promise((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
    });

    expect(frame).not.toHaveBeenCalled();
  });

  it('drops what the file before it left on window, the page and the storages', async () => {
    const previousDocument = document;
    Object.assign(window, { [LEFT_BEHIND]: true });
    document.body.innerHTML = '<p>left behind</p>';
    localStorage.setItem(LEFT_BEHIND, 'yes');
    window.history.replaceState(null, '', '#/left-behind');

    await startOnFreshGlobals();

    expect(LEFT_BEHIND in window).toBe(false);
    expect(document).not.toBe(previousDocument);
    expect(document.body.innerHTML).toBe('');
    expect(localStorage.getItem(LEFT_BEHIND)).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('builds the page on Node’s own request classes, however many windows the worker had', async () => {
    await startOnFreshGlobals();
    await startOnFreshGlobals();

    const request = new Request('http://localhost/x', {
      signal: AbortSignal.timeout(1_000),
    });
    expect(request).toBeInstanceOf(Request);
    expect({}).not.toBeInstanceOf(Request);
    expect(new URL('/a', 'http://localhost').href).toBe('http://localhost/a');
  });

  it('answers every window function for the new page, not for the closed one', async () => {
    await startOnFreshGlobals();
    document.body.textContent = 'selected';
    window.getSelection()!.selectAllChildren(document.body);

    expect(window.getSelection()!.toString()).toBe('selected');
    expect(getComputedStyle(document.body).display).toBe('block');
  });

  it('puts back a DOM property and a listener the file before it replaced', async () => {
    const heard = vi.fn();
    window.addEventListener('resize', heard);
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get: () => 999,
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1,
    });

    await startOnFreshGlobals();
    window.dispatchEvent(new Event('resize'));

    expect(heard).not.toHaveBeenCalled();
    expect(document.createElement('div').offsetHeight).toBe(0);
    expect(window.innerWidth).toBe(1024);
  });
});
