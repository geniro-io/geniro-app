// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as helpHintModule from '../components/help-hint';
import type { McpSource, McpSourceDocument } from './new-config-profile';
import {
  NewConfigProfileDialog,
  type NewConfigProfileRequest,
} from './new-config-profile-dialog';

const renders = vi.hoisted(() => ({ hints: 0 }));

vi.mock('../components/help-hint', async (importOriginal) => {
  const actual = await importOriginal<typeof helpHintModule>();
  return {
    ...actual,
    HelpHint: (props: Parameters<typeof actual.HelpHint>[0]) => {
      renders.hints += 1;
      return actual.HelpHint(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const SOURCES: McpSource[] = [{ label: 'Default', configDir: null }];

let container: HTMLElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(
  onCreate: (request: NewConfigProfileRequest) => Promise<void>,
): Promise<void> {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const read = (): Promise<McpSourceDocument> =>
    Promise.resolve({ servers: [] } as unknown as McpSourceDocument);
  await act(async () => {
    root.render(
      <NewConfigProfileDialog
        agent="claude"
        open
        sources={SOURCES}
        readSource={read}
        onCreate={onCreate}
        onClose={() => undefined}
      />,
    );
  });
}

function typeText(el: HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('new configuration — typing redraws the name, not the dialog', () => {
  it('leaves the help hints alone while the name is typed, and creates with the name', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    await render(onCreate);
    const field = document.body.querySelector<HTMLInputElement>(
      '#new-config-profile-name',
    )!;
    const before = renders.hints;

    for (const value of ['W', 'Wo', 'Wor', 'Work']) {
      typeText(field, value);
    }

    expect(field.value).toBe('Work');
    expect(renders.hints).toBe(before);
    await act(async () => {
      document.body
        .querySelector<HTMLFormElement>('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
    });
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Work' }),
    );
  });
});
