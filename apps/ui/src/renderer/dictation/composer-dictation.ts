import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import { isComposerSendKey } from '../chats/composer-keys';
import { useLiveValueFact } from '../components/live-value';
import { swallowHeldKey } from '../components/ui/held-key';
import { isRemoteRuntime } from '../remote/remote-session';
import type {
  DictationNotice,
  DictationPhase,
  DictationPlace,
} from './dictation';
import { useVoiceInput } from './voice-input';
import { dictation } from './window-dictation';

export interface ComposerDictation extends DictationPlace {
  /** This is the open thread's own field, which the shortcut falls back to. */
  thread?: boolean;
}

export interface ComposerDictationView {
  place: DictationPlace;
  /** Null while this field is not being dictated into. */
  phase: DictationPhase | null;
  /** Another field of this window is being dictated into. */
  elsewhere: boolean;
  notice: DictationNotice | null;
  /** The words stopped coming while this field records. */
  textAtEnd: boolean;
  /** Its last text has only just landed: the presses that send read as unavailable, and are. */
  landed: boolean;
  offered: boolean;
  focusField: () => void;
}

function fieldIn(root: HTMLElement | null): HTMLTextAreaElement | null {
  return (
    root?.querySelector<HTMLTextAreaElement>(
      'textarea[data-slot="composer-field"]',
    ) ?? null
  );
}

/**
 * One message field's side of the window's dictation: it offers itself as the
 * place to write, and while it is being dictated into it takes Escape and Enter
 * before anything else on the screen, and for a moment after it, Enter and the
 * send that took the check mark's place, never Stop. Null where there is no
 * dictation: on a phone, and with voice input off.
 */
export function useComposerDictation(
  place: ComposerDictation | undefined,
  root: RefObject<HTMLElement | null>,
  empty: boolean,
): ComposerDictationView | null {
  const { settings } = useVoiceInput();
  const available =
    place !== undefined && !isRemoteRuntime() && settings.mode !== 'off';
  const key = place?.key ?? null;
  const rewrite = place?.rewrite;
  const thread = place?.thread === true;
  const phase = useLiveValueFact(dictation.state, ({ active }) =>
    key !== null && active?.key === key ? active.phase : null,
  );
  const elsewhere = useLiveValueFact(
    dictation.state,
    ({ active }) => active !== null && active.key !== key,
  );
  const notice = useLiveValueFact(dictation.state, ({ notices }) =>
    key === null ? null : (notices[key] ?? null),
  );
  const textAtEnd = useLiveValueFact(
    dictation.state,
    ({ active }) => active?.key === key && active.textAtEnd === true,
  );
  const landed = useLiveValueFact(
    dictation.state,
    (state) => key !== null && state.landed === key,
  );
  const offered = useLiveValueFact(
    dictation.state,
    ({ offer }) => offer !== null && offer === key,
  );

  // Before paint: words still being written must never meet another draft in this field.
  useLayoutEffect(() => {
    if (!available || key === null || rewrite === undefined) {
      return;
    }
    return dictation.register({
      place: { key, rewrite },
      root: () => root.current,
      field: () => fieldIn(root.current),
      thread,
    });
  }, [available, key, rewrite, thread, root]);

  // The pressed control leaves with its row and would drop focus to the page.
  const drawn = useRef({ key, phase });
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = { key, phase };
    if (
      before.key === key &&
      before.phase !== phase &&
      document.activeElement === document.body
    ) {
      fieldIn(root.current)?.focus();
    }
  }, [phase, key, root]);

  useEffect(() => {
    if (phase === null) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      const { target } = event;
      if (
        event.isComposing ||
        (target !== document.body &&
          !(target instanceof Node && root.current?.contains(target) === true))
      ) {
        return;
      }
      const cancels = event.key === 'Escape';
      const inserts =
        isComposerSendKey(event) &&
        (target === document.body || target === fieldIn(root.current));
      if (!cancels && !inserts) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) {
        return;
      }
      // Held on, the key would go on to stop the agent or send the message.
      swallowHeldKey();
      if (cancels) {
        dictation.cancel();
      } else {
        dictation.finish();
      }
    };
    const onCompose = ({ type }: CompositionEvent): void => {
      dictation.composing = type === 'compositionstart';
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('compositionstart', onCompose, true);
    window.addEventListener('compositionend', onCompose, true);
    return () => {
      dictation.composing = false;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('compositionstart', onCompose, true);
      window.removeEventListener('compositionend', onCompose, true);
    };
  }, [phase, root]);

  useEffect(() => {
    if (!available || key === null) {
      return;
    }
    // Read off the draft itself, not the drawn state: a press can come before the row is drawn again.
    const isSend = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      root.current?.contains(target) === true &&
      target.closest('[data-sends]') !== null;
    const guard = (event: MouseEvent | KeyboardEvent): void => {
      const { target } = event;
      const sends =
        event instanceof KeyboardEvent
          ? (isComposerSendKey(event) && target === fieldIn(root.current)) ||
            (['Enter', ' '].includes(event.key) && isSend(target))
          : isSend(target);
      if (!sends || !dictation.hasJustLanded(key)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event instanceof KeyboardEvent && !event.repeat) {
        swallowHeldKey();
      }
    };
    window.addEventListener('keydown', guard, true);
    window.addEventListener('click', guard, true);
    return () => {
      window.removeEventListener('keydown', guard, true);
      window.removeEventListener('click', guard, true);
    };
  }, [available, key, root]);

  // A notice about words "in the message" goes with the message.
  useEffect(() => {
    if (empty && key !== null) {
      dictation.forget(key);
    }
  }, [empty, key]);

  if (!available || key === null || rewrite === undefined) {
    return null;
  }
  return {
    place: { key, rewrite },
    phase,
    elsewhere,
    notice,
    textAtEnd,
    landed,
    offered,
    focusField: () => fieldIn(root.current)?.focus(),
  };
}
