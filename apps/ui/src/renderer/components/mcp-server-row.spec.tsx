// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { McpServerRow, type McpServerRowProps } from './mcp-server-row';
import { McpSignInOnMac } from './mcp-sign-in-panel';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderRow(props: Partial<McpServerRowProps> = {}): HTMLElement {
  act(() => {
    root.render(
      <ul>
        <McpServerRow
          slot="row"
          name="stand-echo"
          tone="ok"
          word="Ready · 1 tool"
          {...props}
        />
      </ul>,
    );
  });
  return container.querySelector<HTMLElement>('[data-slot="row"]')!;
}

describe('McpServerRow', () => {
  it.each(['regular', 'compact'] as const)(
    'says on a phone the state it shows in its own column on a desktop (%s)',
    (density) => {
      const row = renderRow({ density, line: 'node stand-mcp-echo.mjs' });

      const phoneState = row.querySelector<HTMLElement>(
        '[data-slot="mcp-row-phone-state"]',
      );
      expect(phoneState?.className.split(' ')).toContain('sm:hidden');
      expect(phoneState?.textContent).toBe('Ready · 1 tool');
      expect(
        row.querySelector('[data-slot="mcp-row-state"]')?.className.split(' '),
      ).toContain('max-sm:hidden');
    },
  );

  it('moves the source tag onto the state line on a phone, shown whole or not at all', () => {
    const row = renderRow({ tag: 'Global' });

    const tags = [
      ...row.querySelectorAll<HTMLElement>('[data-slot="mcp-server-source"]'),
    ];
    expect(tags.map((t) => t.textContent)).toEqual(['Global', 'Global']);
    const [onNameLine, onStateLine] = tags;
    expect(onNameLine?.className.split(' ')).toContain('max-sm:hidden');
    const stateLine = onStateLine?.closest<HTMLElement>(
      '[data-slot="mcp-row-phone-state"]',
    );
    expect(stateLine).not.toBeNull();
    expect(stateLine?.className.split(' ')).toEqual(
      expect.arrayContaining(['flex-wrap', 'overflow-hidden', 'h-[18px]']),
    );
    expect(onStateLine?.className.split(' ')).toContain('shrink-0');
  });

  it('leaves the line off a phone unless it is why the server waits on the user', () => {
    const row = renderRow({ line: 'mcp.example.test' });

    expect(
      row
        .querySelector<HTMLElement>('[data-slot="mcp-server-line"]')!
        .className.split(' '),
    ).toContain('max-sm:hidden');
    expect(row.querySelector('[data-slot="mcp-server-phone-line"]')).toBeNull();
  });

  it('draws the reason under the row on a phone, wrapping to two lines and opening the details', () => {
    const onPress = vi.fn();
    const row = renderRow({
      line: 'Connection closed',
      lineLead: 'Off in this project',
      lineOnPhone: true,
      open: { title: 'Details of stand-echo', onPress },
    });
    const reason = row.querySelector<HTMLElement>(
      '[data-slot="mcp-server-phone-line"]',
    )!;

    expect(reason.parentElement).toBe(row);
    expect(reason.textContent).toBe('Off in this project · Connection closed');
    const classes = reason.className.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining(['sm:hidden', 'line-clamp-2']),
    );
    expect(classes).not.toContain('truncate');
    expect(classes.filter((name) => /^(p|py|pb)-/.test(name))).toEqual([]);

    act(() => reason.click());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('gives the reason a server fails two lines on a wide row, so its advice is not cut off, and an address one', () => {
    const lineOf = (props: Partial<McpServerRowProps>): DOMTokenList =>
      renderRow(props).querySelector('[data-slot="mcp-server-line"]')!
        .classList;

    const bad = lineOf({
      line: 'Address not found — check your network, others failed too — a.invalid',
      lineBad: true,
    });
    expect(bad.contains('line-clamp-2')).toBe(true);
    expect(bad.contains('truncate')).toBe(false);

    expect(
      lineOf({ line: 'https://a.example.com/mcp' }).contains('truncate'),
    ).toBe(true);
  });

  it.each([
    ['regular', 'pl-[40px]'],
    ['compact', 'pl-[28px]'],
  ] as const)(
    'gives the sign-in note its own line on a phone, under the name (%s)',
    (density, indent) => {
      const row = renderRow({ density, fix: <McpSignInOnMac /> });
      const note = row.querySelector('[data-slot="mcp-sign-in-on-mac"]')!;
      const fix = note.closest<HTMLElement>('[data-slot="mcp-row-fix"]')!;
      const only = 'max-sm:has-[[data-slot=mcp-sign-in-on-mac]]:';

      expect(fix.parentElement!.className.split(' ')).toContain(
        `${only}flex-wrap`,
      );
      expect(fix.className.split(' ')).toEqual(
        expect.arrayContaining([
          `${only}order-last`,
          `${only}w-full`,
          `${only}${indent}`,
        ]),
      );
    },
  );
});
