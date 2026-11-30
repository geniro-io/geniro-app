// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SendButton } from './send-button';

let container: HTMLElement;
let root: Root;

function mount(ui: React.ReactElement): HTMLButtonElement {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(ui));
  return container.querySelector('button') as HTMLButtonElement;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const send = {
  label: 'Send',
  title: 'Send',
  busy: false,
};

describe('SendButton', () => {
  it("draws the arrow in the primary foreground, not the icon size's muted one", () => {
    const button = mount(
      <SendButton {...send} disabled={false} onClick={() => {}} />,
    );
    expect(button.classList.contains('text-primary-foreground')).toBe(true);
    expect(button.classList.contains('text-muted-foreground')).toBe(false);
  });

  it('is dimmed and refuses a press while there is nothing to send', () => {
    const onClick = vi.fn();
    const button = mount(<SendButton {...send} disabled onClick={onClick} />);
    expect(button.disabled).toBe(true);
    expect(button.classList.contains('disabled:bg-accent')).toBe(true);
    expect(button.classList.contains('disabled:text-hint')).toBe(true);
    act(() => button.click());
    expect(onClick).not.toHaveBeenCalled();
  });

  it('sends on a press once there is something to send', () => {
    const onClick = vi.fn();
    const button = mount(
      <SendButton {...send} disabled={false} onClick={onClick} />,
    );
    act(() => button.click());
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
