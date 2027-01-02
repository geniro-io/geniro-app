import { act } from 'react';

import { ASK_AFTER_MS } from '../chats/use-suggested-reply';

export const pastAskDelay = (): Promise<void> =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ASK_AFTER_MS + 100);
      }),
  );
