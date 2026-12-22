// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { AnsiText } from './ansi-text';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const ESC = '\u001b';

describe('AnsiText', () => {
  it('draws a coloured run in that colour’s TOKEN class', () => {
    // The colour comes from the palette, never from the stream: a terminal's
    // own green is built for a black background.
    const el = render(<AnsiText text={`${ESC}[32mPASS${ESC}[0m 42 tests`} />);

    const span = el.querySelector('[data-ansi-color="green"]')!;
    expect(span.textContent).toBe('PASS');
    expect(span.className).toContain('text-ansi-green');
    // …and no colour literal reaches the DOM.
    expect(el.innerHTML).not.toContain('#');
  });

  it('renders the whole text, codes removed', () => {
    // The reader's own check: whatever the styling, the characters are all
    // there and none of the escape sequences are.
    const el = render(
      <AnsiText text={`${ESC}[31merror${ESC}[0m: ${ESC}[2Kbuilding`} />,
    );

    expect(el.textContent).toBe('error: building');
  });
});
