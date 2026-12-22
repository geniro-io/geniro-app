import { describe, expect, it } from 'vitest';

import { fitPath } from './fit-path';

const within =
  (chars: number) =>
  (text: string): boolean =>
    text.length <= chars;
const ROOT = '/Users/dev/acme/apps/web/src/features/case-workflow/widgets';
const PANEL = `${ROOT}/case-phase-panel/index.ts`;
const LIST = `${ROOT}/receipts-list/index.ts`;

describe('fitPath', () => {
  it('leaves what fits as it stands', () => {
    expect(fitPath(`Read \`${PANEL}\``, within(200))).toBe(`Read \`${PANEL}\``);
  });

  it('cuts a path from its start at a folder, behind one ellipsis, the verb kept', () => {
    expect(fitPath(`Read \`${PANEL}\``, within(45))).toBe(
      'Read `…/widgets/case-phase-panel/index.ts`',
    );
    expect(fitPath(PANEL, within(36))).toBe(
      '…/widgets/case-phase-panel/index.ts',
    );
  });

  it('gives up the words before the path ahead of the file’s name', () => {
    expect(fitPath(`Read \`${PANEL}\``, within(15))).toBe('Read …/index.ts');
    expect(fitPath(`grep "openSignedUrl" \`${PANEL}\``, within(20))).toBe(
      'grep "open…/index.ts',
    );
  });

  it('cuts a name too long alone from its start, keeping the extension', () => {
    expect(
      fitPath(
        'Edit `/a/case-phase-filing-receipts-panel.component.tsx`',
        within(24),
      ),
    ).toBe('Edit …anel.component.tsx');
  });
});
