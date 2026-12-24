// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { DIAGNOSIS_SCRIPT } from './artifact-preview';

/** The attribute the daemon's wrapper sets once it has applied the host's theme. */
const WRAPPER_MARK = /ARTIFACT_THEMED_ATTRIBUTE = '([^']+)'/.exec(
  readFileSync(
    join(__dirname, '../../../daemon/src/v1/agents/utils/artifact-page.ts'),
    'utf8',
  ),
)?.[1];

const diagnose = (): { themed: boolean } =>
  (new Function(`return ${DIAGNOSIS_SCRIPT}`) as () => { themed: boolean })();

describe('what a preview reads as the host’s theme having reached a page', () => {
  afterEach(() => {
    for (const { name } of [...document.documentElement.attributes]) {
      document.documentElement.removeAttribute(name);
    }
  });

  it('is not a theme variable the page sets itself', () => {
    document.documentElement.style.setProperty('--geniro-bg', '#ffffff');

    expect(diagnose().themed).toBe(false);
  });

  it('is the mark the daemon’s wrapper leaves', () => {
    document.documentElement.setAttribute(WRAPPER_MARK ?? 'data-no-mark', '');

    expect(diagnose().themed).toBe(true);
  });
});
