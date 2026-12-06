// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as switchModule from '../components/ui/switch';
import { TeamMetaDialog } from './team-meta-dialog';

const renders = vi.hoisted(() => ({ switches: 0 }));

vi.mock('../components/ui/switch', async (importOriginal) => {
  const actual = await importOriginal<typeof switchModule>();
  return {
    ...actual,
    Switch: (props: Parameters<typeof actual.Switch>[0]) => {
      renders.switches += 1;
      return actual.Switch(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function typeText(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('team meta dialog — typing redraws the field, not the dialog', () => {
  it('leaves the limit switch alone while the name and description are typed, and submits them', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const onSubmit = vi.fn();
    act(() => {
      root!.render(
        <TeamMetaDialog
          open
          busy={false}
          title="New team"
          submitLabel="Create"
          busyLabel="Creating…"
          maxActiveTurnsCeiling={8}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />,
      );
    });
    const name = document.body.querySelector<HTMLInputElement>('#team-name')!;
    const description =
      document.body.querySelector<HTMLTextAreaElement>('#team-description')!;
    const before = renders.switches;

    for (const text of ['R', 'Re', 'Rev']) {
      typeText(name, text);
    }
    typeText(description, 'Checks');

    expect(name.value).toBe('Rev');
    expect(renders.switches).toBe(before);
    act(() => {
      document.body
        .querySelector<HTMLFormElement>('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
    });
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Rev',
      description: 'Checks',
    });
  });
});
