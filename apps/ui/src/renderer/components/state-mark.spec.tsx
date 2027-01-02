import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { type MarkState, STATE_GLYPH, StateGlyph } from './state-mark';

describe('StateGlyph', () => {
  it('turns for a working state alone', () => {
    const turning = (Object.keys(STATE_GLYPH) as MarkState[]).filter((state) =>
      renderToStaticMarkup(<StateGlyph state={state} />).includes(
        'data-slot="spinner"',
      ),
    );
    expect(turning).toEqual(['working']);
  });
});
