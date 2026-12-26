import { type RefObject, use, useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

import { isComposerSendKey } from '../chats/composer-keys';
import { useLiveValueFact } from '../components/live-value';
import { swallowHeldKey } from '../components/ui/held-key';
import { isRemoteRuntime } from '../remote/remote-session';
import type {
  DictationNotice,
  DictationPhase,
  DictationPlace,
} from './dictation';
import { NamesAroundContext } from './names-around';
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
  /** A pause sends the message being dictated here. */
  sends: boolean;
  /** Its last text has only just landed: the presses that send read as unavailable, and are. */
  landed: boolean;
  offered: boolean;
  focusField: () => void;
}

/** A kind of field that can be dictated into. Its objects are constants: the hook subscribes by them. */
export interface DictatedFieldKind {
  /** Finds the field among what its root holds. */
  selector: string;
  /** The key press that sends or saves what the field holds. */
  submits: (event: KeyboardEvent) => boolean;
  /** Its Enter sends a message, which a pause may do for a user who asked for it. */
  sendsByPause: boolean;
}

const MESSAGE_FIELD: DictatedFieldKind = {
  selector: 'textarea[data-slot="composer-field"]',
  submits: isComposerSendKey,
  sendsByPause: true,
};

function fieldIn(
  root: HTMLElement | null,
  { selector }: DictatedFieldKind,
): HTMLTextAreaElement | null {
  return root?.querySelector<HTMLTextAreaElement>(selector) ?? null;
}

/** What holds the field: its dialog, whose every other control would act on a text half said, else the field's own root. */
const surfaceOf = (root: HTMLElement | null): HTMLElement | null =>
  root?.closest<HTMLElement>('[role="dialog"]') ?? root;

const pressEnterIn = (field: HTMLTextAreaElement | null): void => {
  // The words landed a moment ago: until they are drawn, the screen would take this Enter as one of the recording's.
  flushSync(() => undefined);
  field?.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    }),
  );
};

/**
 * One field's side of the window's dictation: it offers itself as the place to
 * write, and while it is being dictated into it takes Escape and Enter before
 * anything else on the screen, its dialog included, and for a moment after it,
 * the key and the press that send or save, never Stop. Null where there is no
 * dictation: on a phone, and with voice input off.
 */
export function useComposerDictation(
  place: ComposerDictation | undefined,
  root: RefObject<HTMLElement | null>,
  empty: boolean,
  kind: DictatedFieldKind = MESSAGE_FIELD,
): ComposerDictationView | null {
  const names = use(NamesAroundContext);
  const { settings } = useVoiceInput();
  const available =
    place !== undefined && !isRemoteRuntime() && settings.mode !== 'off';
  const key = place?.key ?? null;
  const rewrite = place?.rewrite;
  const appends = place?.appends;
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
  const sends = useLiveValueFact(
    dictation.state,
    ({ active }) => active?.key === key && active.sends === true,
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
      place: { key, rewrite, names, appends },
      root: () => root.current,
      field: () => fieldIn(root.current, kind),
      thread,
      ...(kind.sendsByPause
        ? { send: () => pressEnterIn(fieldIn(root.current, kind)) }
        : {}),
    });
  }, [available, key, rewrite, names, appends, thread, root, kind]);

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
      fieldIn(root.current, kind)?.focus();
    }
  }, [phase, key, root, kind]);

  useEffect(() => {
    if (phase === null) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      const { target } = event;
      if (
        event.isComposing ||
        (target !== document.body &&
          !(
            target instanceof Node &&
            surfaceOf(root.current)?.contains(target) === true
          ))
      ) {
        return;
      }
      const cancels = event.key === 'Escape';
      const inserts =
        isComposerSendKey(event) &&
        (target === document.body || target === fieldIn(root.current, kind));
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
  }, [phase, root, kind]);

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
          ? (kind.submits(event) && target === fieldIn(root.current, kind)) ||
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
  }, [available, key, root, kind]);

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
    place: { key, rewrite, names, appends },
    phase,
    elsewhere,
    notice,
    textAtEnd,
    sends,
    landed,
    offered,
    focusField: () => fieldIn(root.current, kind)?.focus(),
  };
}
