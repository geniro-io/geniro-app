import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useLatestCallback } from '../../components/use-latest-callback';
import { ComposerPicturesContext } from '../approval-card';
import {
  foldsInManager,
  type OthersInDock,
  useDockSelection,
} from '../pinned-requests';
import { threadQuestionRelayOfRow } from '../thread-question-card';
import { useThreadFlag } from '../thread-ui-memory';
import { payloadString } from '../transcript-item';
import { AnsweringContext, type WorkAsks } from '../work-asks';
import type { ChatDockCard, ShownDockCard } from './chats-shared';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { RequestCardsPart } from './use-request-cards';
import type { ThreadSignInsPart } from './use-thread-sign-ins';
import type { TranscriptEntriesPart } from './use-transcript-entries';

type Place = 'row' | 'dock';

const threadOf = (card: ShownDockCard): string | null =>
  threadQuestionRelayOfRow(card.payload)?.threadRunId ?? null;

const requestOf = (card: ShownDockCard): string =>
  payloadString(card.payload, 'id') ?? card.id;

/**
 * What waits above the Manager's message box: its own cards, and apart from
 * them the ones of other chats. A started chat's card stands in that chat's row
 * until the dock's own part is opened, and never in both. Every other chat's
 * dock is one list, as it is given.
 */
export function useManagerDock({
  composerDrafts,
  requestCards,
  entries,
  signInParts,
}: {
  composerDrafts: ComposerDraftsPart;
  requestCards: RequestCardsPart;
  entries: TranscriptEntriesPart;
  signInParts: ThreadSignInsPart;
}) {
  const pictures = composerDrafts.attachments.attachments.length;
  const { managerChat, startedRunIds } = requestCards;
  const { renderRequestDockCard } = entries;
  const { dockShown } = signInParts;
  const relayed = managerChat ? dockShown.filter(foldsInManager) : [];
  const own = managerChat
    ? dockShown.filter((card) => !foldsInManager(card))
    : dockShown;
  const [open, setOpen] = useThreadFlag('others-in-dock', false);
  const anyRelayed = relayed.length > 0;
  const hadRelayedRef = useRef(anyRelayed);
  useEffect(() => {
    if (hadRelayedRef.current && !anyRelayed) {
      setOpen(false);
    }
    hadRelayedRef.current = anyRelayed;
  }, [anyRelayed, setOpen]);

  const [pressed, setPressed] = useState<ReadonlyMap<string, Place>>(
    () => new Map(),
  );
  const answering = useLatestCallback(
    (place: Place, requestId: string, sent: void | Promise<void>): void => {
      setPressed((held) => new Map(held).set(requestId, place));
      if (sent instanceof Promise) {
        sent.catch(() =>
          setPressed((held) => {
            const next = new Map(held);
            next.delete(requestId);
            return next;
          }),
        );
      }
    },
    [],
  );
  const inRow = (card: ShownDockCard): boolean => {
    if (!startedRunIds.has(threadOf(card) ?? '')) {
      return false;
    }
    const place = pressed.get(requestOf(card));
    return place === undefined ? !open : place === 'row';
  };
  const here = new Map<string, ShownDockCard[]>();
  const below = new Set<string>();
  const elsewhere = new Set<string>();
  for (const card of relayed) {
    const runId = threadOf(card);
    if (runId === null || !startedRunIds.has(runId)) {
      continue;
    }
    if (inRow(card)) {
      elsewhere.add(card.id);
      here.set(runId, [...(here.get(runId) ?? []), card]);
    } else {
      below.add(runId);
    }
  }
  const [shownId, show] = useDockSelection(
    relayed.filter(({ id }) => !elsewhere.has(id)),
  );
  const answerBelow = useLatestCallback(
    (cardId: string): void => {
      flushSync(() => {
        setOpen(true);
        show(cardId);
      });
      const field = [
        ...document.querySelectorAll<HTMLElement>('[data-dock-card]'),
      ]
        .find((card) => card.dataset.dockCard === cardId)
        ?.querySelector<HTMLTextAreaElement | HTMLInputElement>(
          'textarea, input',
        );
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    },
    [setOpen, show],
  );
  const asks: WorkAsks | null = managerChat
    ? {
        here,
        below,
        answerBelow,
        render: (card) => (
          <AnsweringContext.Provider
            value={(requestId, sent) => answering('row', requestId, sent)}>
            <ComposerPicturesContext.Provider value={pictures}>
              {renderRequestDockCard(card as ChatDockCard)}
            </ComposerPicturesContext.Provider>
          </AnsweringContext.Provider>
        ),
      }
    : null;
  const others: OthersInDock<ShownDockCard> | undefined = managerChat
    ? {
        requests: relayed,
        elsewhere,
        open,
        onOpenChange: setOpen,
        shownId,
        onShow: show,
      }
    : undefined;
  return {
    own,
    others,
    asks,
    answeringInDock: managerChat
      ? (requestId: string, sent: void | Promise<void>): void =>
          answering('dock', requestId, sent)
      : null,
  };
}
