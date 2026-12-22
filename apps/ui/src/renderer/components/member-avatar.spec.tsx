// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AvatarImageLoaderContext } from './avatar-images';
import { AvatarStack, initialsOf, MemberAvatar } from './member-avatar';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

const avatar = (): HTMLElement =>
  container.querySelector<HTMLElement>('[data-slot="avatar"]')!;

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('initialsOf', () => {
  it('takes the first letters of up to two words', () => {
    expect(initialsOf('Poet')).toBe('P');
    expect(initialsOf('Flaky (cursor)')).toBe('FC');
    expect(initialsOf('deep research helper')).toBe('DR');
    expect(initialsOf('')).toBe('?');
  });
});

describe('MemberAvatar', () => {
  it('shows the picture the loader reads', async () => {
    const load = vi.fn(async () => 'data:image/png;base64,AAAA');
    act(() =>
      root.render(
        <AvatarImageLoaderContext.Provider value={load}>
          <MemberAvatar
            name="Ada"
            avatar={{ kind: 'picture', value: 'shown.png' }}
          />
        </AvatarImageLoaderContext.Provider>,
      ),
    );
    await flush();
    expect(load).toHaveBeenCalledWith('shown.png');
    expect(avatar().dataset.avatarKind).toBe('picture');
    expect(avatar().querySelector('img')?.getAttribute('src')).toBe(
      'data:image/png;base64,AAAA',
    );
  });

  it('falls back to initials when the picture fails', async () => {
    const load = vi.fn(async () => {
      throw new Error('404');
    });
    act(() =>
      root.render(
        <AvatarImageLoaderContext.Provider value={load}>
          <MemberAvatar
            name="Ada Lovelace"
            avatar={{ kind: 'picture', value: 'gone.png' }}
          />
        </AvatarImageLoaderContext.Provider>,
      ),
    );
    await flush();
    expect(avatar().dataset.avatarKind).toBe('initials');
    expect(avatar().textContent).toBe('AL');
    expect(avatar().querySelector('img')).toBeNull();
  });

  it('falls back to initials when the read picture cannot be decoded', async () => {
    const load = vi.fn(async () => 'data:image/png;base64,broken');
    act(() =>
      root.render(
        <AvatarImageLoaderContext.Provider value={load}>
          <MemberAvatar
            name="Ada"
            avatar={{ kind: 'picture', value: 'broken.png' }}
          />
        </AvatarImageLoaderContext.Provider>,
      ),
    );
    await flush();
    const image = avatar().querySelector('img')!;
    act(() => {
      image.dispatchEvent(new Event('error'));
    });
    expect(avatar().dataset.avatarKind).toBe('initials');
    expect(avatar().textContent).toBe('A');
  });

});

describe('AvatarStack', () => {
  const people = ['Ada', 'Linus', 'Grace', 'Margaret', 'Alan', 'Barbara'].map(
    (name) => ({ key: name.toLowerCase(), name }),
  );

  it('shows the first few faces, then how many more there are', () => {
    act(() => root.render(<AvatarStack people={people} max={3} total={9} />));
    expect(container.querySelectorAll('[data-slot="avatar"]').length).toBe(3);
    expect(
      container.querySelector('[data-slot="avatar-stack-rest"]')?.textContent,
    ).toBe('+6');
  });

  it('puts one hover text, and one accessible name, on the whole stack in place of the faces’ own', () => {
    act(() =>
      root.render(
        <AvatarStack
          people={people.slice(0, 3)}
          max={2}
          title="Ada, Linus, Grace"
        />,
      ),
    );
    const stack = container.querySelector<HTMLElement>(
      '[data-slot="avatar-stack"]',
    )!;

    expect(stack.getAttribute('title')).toBe('Ada, Linus, Grace');
    expect(stack.getAttribute('role')).toBe('img');
    expect(stack.getAttribute('aria-label')).toBe('Ada, Linus, Grace');
    expect(
      [...stack.querySelectorAll('[data-slot="avatar"]')].map((face) =>
        face.getAttribute('title'),
      ),
    ).toEqual(['', '']);
  });
});
