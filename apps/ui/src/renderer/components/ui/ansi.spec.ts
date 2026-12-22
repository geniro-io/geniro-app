import { describe, expect, it } from 'vitest';

import { parseAnsi, stripAnsi } from './ansi';

/** `ESC` as an escape, never as the byte — see the module's own note. */
const ESC = '\u001b';
const sgr = (params: string): string => `${ESC}[${params}m`;

describe('parseAnsi', () => {
  it('leaves plain text as one unstyled run', () => {
    expect(parseAnsi('Ready in 812ms\n')).toEqual([
      {
        text: 'Ready in 812ms\n',
        color: null,
        bright: false,
        bold: false,
        dim: false,
        italic: false,
        underline: false,
      },
    ]);
  });

  it('reads a colour, and takes it back off at the reset', () => {
    const spans = parseAnsi(`ok ${sgr('31')}FAIL${sgr('0')} done`);
    expect(spans.map((s) => [s.text, s.color])).toEqual([
      ['ok ', null],
      ['FAIL', 'red'],
      [' done', null],
    ]);
  });

  it('reads the BRIGHT half as the same eight names, FLAGGED bright', () => {
    // The name is shared and the brightness is a separate axis, because what
    // "brighter" looks like is a fact about the theme — the light theme lifts
    // only its greys, the dark theme all eight.
    expect(parseAnsi(`${sgr('92')}green`)[0]).toMatchObject({
      color: 'green',
      bright: true,
    });
    expect(parseAnsi(`${sgr('32')}green`)[0]).toMatchObject({
      color: 'green',
      bright: false,
    });
  });

  it('keeps a bright run and its normal twin as SEPARATE spans', () => {
    // They share the colour NAME, so a merge that compares only the name would
    // fold `ESC[90m12:04ESC[39;32m ok` into one span and draw the timestamp at
    // full strength — the exact defect the bright tokens exist to fix.
    const spans = parseAnsi(`${sgr('92')}bright${sgr('32')}normal`);
    expect(spans.map((s) => [s.text, s.bright])).toEqual([
      ['bright', true],
      ['normal', false],
    ]);
  });

  it('reads the first sixteen of the 256-colour palette, and no further', () => {
    expect(parseAnsi(`${ESC}[38;5;2mgreen`)[0]).toMatchObject({
      color: 'green',
      bright: false,
    });
    // 8–15 are the SAME eight again, bright — the palette's own layout, which
    // is why this is one index shift rather than a second table.
    expect(parseAnsi(`${ESC}[38;5;10mgreen`)[0]).toMatchObject({
      color: 'green',
      bright: true,
    });
    // The colour cube has no token to be drawn in, so the run takes the
    // surface's colour — and the parameters are still consumed, or `;208m`
    // would print as text.
    const [span] = parseAnsi(`${ESC}[38;5;208morange`);
    expect(span?.color).toBeNull();
    expect(span?.bright).toBe(false);
    expect(span?.text).toBe('orange');
  });

  it('drops the sequences it cannot honour instead of showing them', () => {
    // A spinner's erase-line, a cursor move, and a window title. Rendered as
    // text these are the visible junk the whole module exists to remove — the
    // escape byte is invisible in HTML and its tail is not.
    expect(stripAnsi(`${ESC}[2K${ESC}[1Gbuilding`)).toBe('building');
    expect(stripAnsi(`${ESC}]0;my title\u0007done`)).toBe('done');
  });

  it('plays a redrawn line out to what a terminal would be showing', () => {
    // One line, rewritten three times by a progress bar. Joined as text it
    // reads as all three at once.
    expect(stripAnsi('10%\r20%\r30%\ndone\n')).toBe('30%\ndone\n');
  });

  it('treats CRLF as a line ending, not as a redraw', () => {
    // The rule above, applied to a CRLF log, would keep only its last line.
    expect(stripAnsi('one\r\ntwo\r\n')).toBe('one\ntwo\n');
  });

  it('survives a truncated sequence at the end of a tail', () => {
    // The output is read as a bounded TAIL, so its first bytes can be the
    // middle of a sequence and its last can be the start of one.
    expect(stripAnsi(`fine${ESC}[3`)).toBe(`fine${ESC}[3`);
    expect(() => parseAnsi(`${ESC}`)).not.toThrow();
  });
});
