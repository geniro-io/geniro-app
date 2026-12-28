// @vitest-environment jsdom
import { act, useState } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { TerminalDock } from './terminal-dock';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

describe('TerminalDock', () => {
  it('carries what is drawn in it to another place whole, and keeps it while there is none', () => {
    let move: (to: string | null) => void = () => undefined;
    const { root, container } = openRoot();
    function Shell(): React.JSX.Element {
      const [places, setPlaces] = useState<Record<string, HTMLElement>>({});
      const [at, setAt] = useState<string | null>('chat');
      move = setAt;
      const slot =
        (name: string) =>
        (node: HTMLElement | null): void => {
          if (node !== null && places[name] !== node) {
            setPlaces((now) => ({ ...now, [name]: node }));
          }
        };
      return (
        <>
          <div id="chat" ref={slot('chat')} />
          <div id="window" ref={slot('window')} />
          <TerminalDock place={at === null ? null : (places[at] ?? null)}>
            <pre>$ pnpm dev</pre>
          </TerminalDock>
        </>
      );
    }
    act(() => root.render(<Shell />));
    const screen = container.querySelector('#chat pre');
    expect(screen).not.toBeNull();

    act(() => move(null));
    expect(container.querySelector('pre')).toBe(screen);

    act(() => move('window'));
    expect(container.querySelector('#window pre')).toBe(screen);
  });

  it('takes a place that left the document without a crash, and the next one after it', () => {
    const moveBefore = vi.fn(function (this: HTMLElement, node: Node): void {
      if (!this.isConnected || !node.isConnected) {
        throw new DOMException('invalid hierarchy', 'HierarchyRequestError');
      }
      this.append(node);
    });
    Object.defineProperty(HTMLElement.prototype, 'moveBefore', {
      configurable: true,
      value: moveBefore,
    });
    onTestFinished(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'moveBefore');
    });
    const { root, container } = openRoot();
    const draw = (place: HTMLElement): void =>
      act(() =>
        root.render(
          <TerminalDock place={place}>
            <pre>$ pnpm dev</pre>
          </TerminalDock>,
        ),
      );
    const foot = document.createElement('div');
    const next = document.createElement('div');
    container.after(foot, next);
    draw(foot);
    const screen = foot.querySelector('pre');

    draw(document.createElement('div'));
    draw(next);
    expect(next.querySelector('pre')).toBe(screen);

    draw(foot);
    expect(foot.querySelector('pre')).toBe(screen);
    expect(moveBefore).toHaveBeenCalledOnce();
    foot.remove();
    next.remove();
  });
});
