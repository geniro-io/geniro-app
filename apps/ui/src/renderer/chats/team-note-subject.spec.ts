import { describe, expect, it } from 'vitest';

import {
  teamNoteSubjectLabel,
  teamNoteSubjectLabels,
} from './team-note-subject';

describe('teamNoteSubjectLabel', () => {
  it.each([
    ['pr:acme/web#971', 'PR #971'],
    ['pr:971', 'PR #971'],
    ['pr:gitlab.example.com/shop/core/web!42', 'MR !42'],
    ['ticket:SHOP-4', 'SHOP-4'],
    ['stand:checkout-fix', 'stand checkout-fix'],
    ['page:https://example.com/a', 'page https://example.com/a'],
  ])('words %s as %s', (subject, label) => {
    expect(teamNoteSubjectLabel(subject)).toBe(label);
  });
});

describe('teamNoteSubjectLabels', () => {
  it('names the repository only for a number two of them share', () => {
    const labels = teamNoteSubjectLabels(
      ['pr:acme/web#12', 'pr:acme/api#12', 'pr:acme/web#971', null].map(
        (subject) => ({ subject }),
      ),
    );
    expect([...labels]).toEqual([
      ['pr:acme/web#12', 'PR web#12'],
      ['pr:acme/api#12', 'PR api#12'],
      ['pr:acme/web#971', 'PR #971'],
    ]);
  });

  it('gives two spellings of one subject one label, as the daemon counts them', () => {
    const labels = teamNoteSubjectLabels([
      { subject: 'stand:Slot 2' },
      { subject: 'stand:slot 2' },
    ]);
    expect([...new Set(labels.values())]).toEqual(['stand Slot 2']);
  });
});
