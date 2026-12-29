// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { aRunCloud } from '../__fixtures__/cloud-places';
import { mountRoots } from '../__tests__/mount-into-document';
import { RemoteWorkRow } from './remote-work-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

async function turnOff(
  runs: { id: string; status: string; location: string | null }[],
): Promise<{
  onChange: ReturnType<typeof vi.fn>;
  cancelChat: ReturnType<typeof vi.fn>;
}> {
  const onChange = vi.fn();
  const cancelChat = vi.fn().mockResolvedValue(undefined);
  const { root, container } = openRoot();
  act(() => {
    root.render(
      <RemoteWorkRow
        checked
        chats={{
          listChats: vi.fn().mockResolvedValue(runs),
          cancelChat,
        }}
        onChange={onChange}
      />,
    );
  });
  await act(async () => {
    container.querySelector<HTMLElement>('[role="switch"]')!.click();
  });
  return { onChange, cancelChat };
}

const button = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.textContent === name,
  );

describe('RemoteWorkRow', () => {
  const inCloud = {
    id: 'r1',
    status: 'running',
    location: 'cloud',
    cloud: aRunCloud(),
  };

  it('turns off at once while no agent works in a cloud', async () => {
    const { onChange } = await turnOff([
      { ...inCloud, status: 'completed' },
      { ...inCloud, location: null },
    ]);

    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('stops the agents that work in a cloud before it turns off', async () => {
    const { onChange, cancelChat } = await turnOff([inCloud]);
    expect(onChange).not.toHaveBeenCalled();

    await act(async () => {
      button('Stop and turn off')!.click();
    });

    expect(cancelChat).toHaveBeenCalledWith({ runId: 'r1' });
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('stays on when the user keeps the agents working', async () => {
    const { onChange, cancelChat } = await turnOff([inCloud]);

    await act(async () => {
      button('Cancel')!.click();
    });

    expect(cancelChat).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stays on when an agent could not be stopped', async () => {
    const { onChange, cancelChat } = await turnOff([inCloud]);
    cancelChat.mockRejectedValueOnce(new Error('no answer'));

    await act(async () => {
      button('Stop and turn off')!.click();
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});
