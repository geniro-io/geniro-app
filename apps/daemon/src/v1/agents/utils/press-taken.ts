import { ConflictException } from '@packages/common';

import type { ItemDao } from '../dao/item.dao';

/** A press sent again after its answer was lost must neither send nor record a second time. */
export async function assertPressNotTaken(
  items: Pick<ItemDao, 'userMessageByClientId'>,
  runId: string,
  clientMessageId: string,
): Promise<void> {
  if ((await items.userMessageByClientId(runId, clientMessageId)) !== null) {
    throw new ConflictException(
      'PRESS_ALREADY_TAKEN',
      'the thread already has what this press sends',
    );
  }
}
