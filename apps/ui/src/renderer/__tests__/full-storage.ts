import { vi } from 'vitest';

import { dropFromDevice } from '../device-storage';

/** Every write refused, as a full storage refuses it; the result gives the storage back. */
export function fillStorage(): () => void {
  const writes = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
  return () => {
    const refused = writes.mock.calls.map(([key]) => key);
    writes.mockRestore();
    refused.forEach(dropFromDevice);
  };
}
