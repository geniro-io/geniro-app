import { describe, expect, it } from 'vitest';

import { caretAfter, changeBetween, LiveDraft } from './live-draft';

const drafted = (text: string, at: number, ...words: string[]): LiveDraft => {
  const draft = new LiveDraft(text, at);
  draft.write(words);
  return draft;
};

describe('changeBetween', () => {
  it('is the smallest change, and the caret tells equal letters apart', () => {
    expect(changeBetween('one two', 'one too three')).toEqual({
      from: 5,
      to: 7,
      text: 'oo three',
    });
    expect(changeBetween('aa', 'aaa', 1)).toEqual({
      from: 0,
      to: 0,
      text: 'a',
    });
    expect(changeBetween('aa', 'aaa', 3)).toEqual({
      from: 2,
      to: 2,
      text: 'a',
    });
  });
});

describe('caretAfter', () => {
  it('goes on with a change that ends at it and stays before one after it', () => {
    const change = { from: 4, to: 6, text: 'longer' };
    expect(caretAfter(3, change)).toBe(3);
    expect(caretAfter(6, change)).toBe(10);
    expect(caretAfter(9, change)).toBe(13);
  });
});

describe('LiveDraft', () => {
  it('moves with typing before it and stays through typing after it', () => {
    const draft = drafted('ab', 1, 'x');
    expect(draft.text).toBe('a x b');
    expect(draft.sync('>>a x b', 2)).toBe(false);
    expect(draft.sync('>>a x b<<', 9)).toBe(false);
    draft.write(['x', 'y']);
    expect(draft.text).toBe('>>a x y b<<');
    draft.clear();
    expect(draft.text).toBe('>>ab<<');
  });

  it('closes when its words are edited, deleted, or the user goes on at its end', () => {
    for (const edited of ['', 'one', 'one to', 'one two typed']) {
      const draft = drafted('', 0, 'one', 'two');
      expect(draft.sync(edited, edited.length)).toBe(true);
      draft.write(['three']);
      expect(draft.text).toBe(`${edited} three`.trim());
    }
  });

  it('takes back every dictated piece and no letter the user typed', () => {
    const draft = drafted('', 0, 'one', 'two');
    draft.sync('one MINE two', 8);
    draft.write(['three']);
    draft.sync('one MINE two three ALSO', 23);
    draft.write(['four']);
    draft.clear();
    expect(draft.text.replace(/\s+/g, ' ').trim()).toBe('MINE ALSO');
    expect(draft.empty).toBe(true);
  });

  it('holds the selected text until the first words come, and gives it back when they go', () => {
    const draft = new LiveDraft('one OLD two', 4, 7);
    expect(draft.empty).toBe(true);
    draft.write([]);
    expect(draft.text).toBe('one OLD two');
    draft.write(['new']);
    expect(draft.text).toBe('one new two');
    expect(draft.empty).toBe(false);
    draft.write([]);
    expect(draft.text).toBe('one OLD two');
    expect(draft.empty).toBe(true);
  });

  it('puts the selected text back beside what the user typed since', () => {
    const typed = new LiveDraft('one OLD two', 4, 7);
    typed.write(['new', 'words']);
    typed.sync('one new MINE words two', 12);
    typed.write(['more']);
    typed.clear();
    expect(typed.text.replace(/\s+/g, ' ')).toBe('one OLD MINE two');

    const deleted = new LiveDraft('one OLD two', 4, 7);
    deleted.write(['new']);
    deleted.sync('one  two', 4);
    deleted.clear();
    expect(deleted.text).toBe('one OLD two');
  });

  it('takes a selected text the user typed over or went on after for theirs', () => {
    for (const mine of ['one MINE two', 'one OLD! two']) {
      const draft = new LiveDraft('one OLD two', 4, 7);
      expect(draft.sync(mine, 8)).toBe(true);
      draft.write(['new']);
      draft.clear();
      expect(draft.text).toBe(mine);
    }
  });
});
