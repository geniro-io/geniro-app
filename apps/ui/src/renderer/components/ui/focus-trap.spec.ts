// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { tabStops } from './focus-trap';

describe('tabStops', () => {
  it('leaves out what stands in an inert element, which the browser never focuses', () => {
    const box = document.createElement('div');
    box.innerHTML =
      '<span inert><button>gone</button></span><button inert>off</button><button>here</button>';

    expect(tabStops(box).map((stop) => stop.textContent)).toEqual(['here']);
  });
});
