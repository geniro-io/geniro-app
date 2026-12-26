import { useContext, useEffect, useState } from 'react';

import {
  AvatarCropUploaderContext,
  AvatarImageLoaderContext,
  loadOnce,
} from '../components/avatar-images';
import { squareOfDataUrl } from '../components/avatar-picker';
import { useLatestCallback } from '../components/use-latest-callback';
import { useReadAgain } from '../components/use-retried-read';
import type { ProposedPicture } from './team-proposal-payload';

type Prepared =
  | { status: 'preparing' }
  /** Each picture's square as base64, by the proposed picture's id. */
  | { status: 'ready'; squares: ReadonlyMap<string, string> }
  /** The members whose picture this window could not open. */
  | { status: 'failed'; memberIds: string[] };

/**
 * The pictures a standing team card proposes, opened and cut square in this
 * window while the user looks at the card: the daemon cannot decode a picture,
 * so this is where a damaged one is found, before Approve rather than after.
 * `send` hands the squares to the daemon, which saves them on the approval.
 */
export function useProposedPictures(
  pictures: readonly ProposedPicture[],
  standing: boolean,
): {
  preparing: boolean;
  failedMemberIds: readonly string[];
  retry: () => void;
  send: () => Promise<void>;
} {
  const loader = useContext(AvatarImageLoaderContext);
  const uploader = useContext(AvatarCropUploaderContext);
  const [prepared, setPrepared] = useState<Prepared>({ status: 'preparing' });
  const needed = standing && pictures.length > 0;
  const { attempt, retry } = useReadAgain(
    needed && prepared.status === 'failed',
  );
  // By content: a card read again from its row is a new array of the same pictures.
  const asked = JSON.stringify(pictures);

  useEffect(() => {
    if (!needed || loader === null) {
      return;
    }
    let live = true;
    setPrepared({ status: 'preparing' });
    void Promise.all(
      (JSON.parse(asked) as ProposedPicture[]).map(async ({ memberId, id }) => {
        try {
          const square = await squareOfDataUrl(await loadOnce(loader, id));
          return { memberId, id, square };
        } catch {
          return { memberId, id, square: null };
        }
      }),
    ).then((results) => {
      if (!live) {
        return;
      }
      const failed = results.filter(({ square }) => square === null);
      setPrepared(
        failed.length > 0
          ? {
              status: 'failed',
              memberIds: failed.map(({ memberId }) => memberId),
            }
          : {
              status: 'ready',
              squares: new Map(
                results.map(({ id, square }) => [id, square ?? '']),
              ),
            },
      );
    });
    return () => {
      live = false;
    };
  }, [asked, needed, loader, attempt]);

  const send = useLatestCallback(async (): Promise<void> => {
    if (!needed) {
      return;
    }
    if (prepared.status !== 'ready' || uploader === null) {
      throw new Error('the pictures are not ready');
    }
    for (const [id, square] of prepared.squares) {
      await uploader(id, square);
    }
  }, [needed, prepared, uploader]);

  return {
    preparing: needed && prepared.status === 'preparing',
    failedMemberIds:
      needed && prepared.status === 'failed' ? prepared.memberIds : [],
    retry,
    send,
  };
}
