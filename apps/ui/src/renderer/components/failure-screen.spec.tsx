// @vitest-environment jsdom
import { TriangleAlert } from 'lucide-react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { CopyableDetails } from './error-details';
import { FailureScreen } from './failure-screen';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(),
}));

vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const DETAILS =
  'Sign-in refused: {"password": "synthetic value two", "code": 401}';

async function copied(container: HTMLElement): Promise<string> {
  const copy = [...container.querySelectorAll('button')].find(
    (node) =>
      node.textContent === 'Copy details' ||
      node.getAttribute('aria-label') === 'Copy details',
  );
  await act(async () => copy?.click());
  return String(writeClipboardMock.mock.lastCall?.[0]);
}

afterEach(() => writeClipboardMock.mockReset());

describe('a password with spaces in it', () => {
  it('is whole out of what a failure screen shows and copies', async () => {
    const container = render(
      <FailureScreen
        icon={TriangleAlert}
        title="Geniro could not start"
        text="Try again."
        details={DETAILS}
        action="Try again"
      />,
    );
    const details = [...container.querySelectorAll('button')].find(
      (node) => node.textContent === 'Details',
    );
    act(() => details?.click());

    const hidden = 'Sign-in refused: {"password": "[hidden]", "code": 401}';
    expect(container.querySelector('pre')?.textContent).toBe(hidden);
    expect(await copied(container)).toBe(hidden);
  });

  it('is whole out of what the details under an error copy', async () => {
    const container = render(<CopyableDetails text={DETAILS} />);

    expect(await copied(container)).not.toMatch(/synthetic|value|two/);
  });
});
