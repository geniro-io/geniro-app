// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InTheShell } from '../__tests__/in-the-shell';
import { MemberSheet } from './member-sheet';
import { AUTOSAVE_DELAY_MS } from './use-autosave';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

async function type(text: string): Promise<void> {
  const field = document.querySelector<HTMLInputElement>(
    '#member-commit-email',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
  });
}

describe('MemberSheet — an agent’s own commit address', () => {
  it('is written trimmed once the user pauses, and dropped when emptied', async () => {
    const onPatch = vi.fn();
    await act(async () => {
      root.render(
        <InTheShell>
          <MemberSheet
            member={{
              id: 'ada',
              name: 'Ada',
              agent: 'claude',
              approval: 'ask',
            }}
            person={{ name: 'Ada', job: 'Agent' }}
            issuesFor={() => []}
            problems={[]}
            fullScreen={false}
            active
            openView={{ name: 'commit' }}
            runsOn={() => null}
            backups={() => null}
            backup={() => null}
            tools={null}
            commitPlaceholder="ada@agents.local"
            menuItems={[]}
            onMenu={() => undefined}
            uploadAvatar={async () => ''}
            onPatch={onPatch}
            onClose={() => undefined}
          />
        </InTheShell>,
      );
    });

    await type('  ada@example.com ');
    expect(onPatch).toHaveBeenLastCalledWith({
      commitEmail: 'ada@example.com',
    });

    await type('');
    expect(onPatch).toHaveBeenLastCalledWith({ commitEmail: undefined });
  });
});
