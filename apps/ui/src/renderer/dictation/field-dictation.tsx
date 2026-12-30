import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { showTypedField } from '../chats/use-keep-field-in-view';
import { useLiveValueFact } from '../components/live-value';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import {
  type ComposerDictationView,
  type DictatedFieldKind,
  useComposerDictation,
} from './composer-dictation';
import type { DictationPhase } from './dictation';
import {
  DictationAlert,
  DictationAnnouncer,
  DictationAtEndNote,
  DictationButton,
  DictationInsertButton,
  DictationRow,
} from './dictation-controls';
import { dictation } from './window-dictation';

const isEnter = ({ key, isComposing }: KeyboardEvent): boolean =>
  key === 'Enter' && !isComposing;

const kindOf = (submits: DictatedFieldKind['submits']): DictatedFieldKind => ({
  selector: 'textarea',
  submits,
  sendsByPause: false,
});

/** What the keys of a field outside the message composer do. Dictation never sends or saves any of them by itself. */
export const FIELD_KINDS = {
  /** Enter adds a line. */
  text: kindOf(() => false),
  /** Enter answers, Shift+Enter adds a line. */
  answer: kindOf((event) => isEnter(event) && !event.shiftKey),
  /** ⌘Enter saves, Enter adds a line. */
  edit: kindOf((event) => isEnter(event) && (event.metaKey || event.ctrlKey)),
} as const;

/** Said on what waits for {@link useDictatingInto}. */
export const DICTATING_TITLE = 'Finish the dictation first';

/** Whether one of these drafts is being dictated into: what would send, save or replace it waits until the words are there. */
export function useDictatingInto(ids: readonly string[]): boolean {
  return useLiveValueFact(
    dictation.state,
    ({ active }) => active !== null && ids.includes(active.key),
  );
}

/**
 * Dictation into a field outside `MessageComposer`, whose draft `rewrite`
 * changes. Such a draft goes with its field, so words that come after it are
 * offered to copy; one that outlives its field says so with `isKept`.
 */
export function useFieldDictation({
  id,
  root,
  empty,
  rewrite,
  open = true,
  isKept = () => false,
  appends = () => false,
  kind = FIELD_KINDS.text,
}: {
  /** Names the draft in this window. */
  id: string | null;
  /** Holds the field and its controls, and no other text field. */
  root: RefObject<HTMLElement | null>;
  empty: boolean;
  rewrite: (change: (text: string) => string) => void;
  /** The field is there to be written into. */
  open?: boolean;
  /** Whether a draft whose field has gone can still be written into. */
  isKept?: () => boolean;
  /** Whether the text is selected only because the field opened so: the words go after it. */
  appends?: () => boolean;
  kind?: DictatedFieldKind;
}): ComposerDictationView | null {
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = open ? id : null;
    return () => {
      shown.current = null;
    };
  }, [id, open]);
  const changeIn = useLatestCallback(
    (draft: string, change: (text: string) => string): boolean => {
      if (shown.current !== draft && !isKept()) {
        return false;
      }
      rewrite(change);
      return true;
    },
    [],
  );
  const appendsNow = useLatestCallback(() => appends(), []);
  const place = useMemo(
    () =>
      id === null || !open
        ? undefined
        : {
            key: id,
            rewrite: (change: (text: string) => string) => changeIn(id, change),
            appends: appendsNow,
          },
    [id, open, changeIn, appendsNow],
  );
  return useComposerDictation(place, root, empty, kind);
}

/** What a field shows of its dictation above its text: why nothing, or not everything, was written. */
export function FieldDictationNotice({
  view,
}: {
  view: ComposerDictationView | null;
}): React.JSX.Element | null {
  return view === null || view.notice === null ? null : (
    <div data-slot="field-dictation-alert" className="pb-[8px]">
      <DictationAlert view={view} />
    </div>
  );
}

/** Keeps the recording on screen as it starts and as its words make the field taller: the microphone is never on out of sight. */
function useRecordingInSight(
  row: RefObject<HTMLElement | null>,
  phase: DictationPhase | null,
): void {
  const recording = phase !== null;
  useLayoutEffect(() => {
    const shown = row.current;
    // A card that scrolls its field keeps it in view as it grows by itself.
    if (!recording || shown === null || showTypedField(shown)) {
      return;
    }
    const show = (): void => shown.scrollIntoView?.({ block: 'nearest' });
    show();
    if (typeof ResizeObserver === 'undefined' || !shown.parentElement) {
      return;
    }
    const grown = new ResizeObserver(show);
    grown.observe(shown.parentElement);
    return () => grown.disconnect();
  }, [row, recording]);
}

/** As wide as the microphone, whose place it keeps. */
const MICROPHONE_PLACE = (
  <span aria-hidden="true" className="-mr-[4px] size-[28px] shrink-0" />
);

/**
 * The row of actions under a field: `children` places the microphone among
 * them. The recording stands over the actions, which keep their room, so the
 * field stays where it is when one starts or ends.
 */
export function DictatedActions({
  view,
  className,
  children,
  ...props
}: Omit<ComponentProps<'div'>, 'children'> & {
  view: ComposerDictationView | null;
  children: (microphone: ReactNode) => ReactNode;
}): React.JSX.Element {
  const phase = view?.phase ?? null;
  const row = useRef<HTMLDivElement>(null);
  useRecordingInSight(row, phase);
  const layer = cn('col-start-1 row-start-1 flex items-center', className);
  return (
    <>
      {view?.textAtEnd ? <DictationAtEndNote /> : null}
      <div
        ref={row}
        data-slot="field-actions"
        className="grid grid-cols-[minmax(0,1fr)]"
        {...props}>
        {view === null ? null : <DictationAnnouncer view={view} />}
        <div
          className={cn(
            view !== null && 'box-content min-h-[30px]',
            layer,
            phase !== null && 'invisible',
          )}>
          {children(
            view === null ? null : phase === null ? (
              <DictationButton view={view} disabled={false} />
            ) : (
              MICROPHONE_PLACE
            ),
          )}
        </div>
        {phase === null ? null : (
          <div className={layer}>
            <DictationRow phase={phase} className="-ml-[8px]" />
            <DictationInsertButton phase={phase} />
          </div>
        )}
      </div>
    </>
  );
}

/** Where a field with no row of actions under it keeps its microphone. */
export type DictatedLook =
  /** In a row of its own inside the field's box, under the text. */
  | 'row'
  /** At the end of the text's line while a recording fits there too, else in a row under the text. */
  | 'line';

/** A field's frame and focus, drawn by the box that holds the field and what stands with it. */
export const FIELD_BOX_CLASS =
  'bg-card shadow-[inset_0_0_0_1px_var(--border)] transition-shadow duration-fast ease-standard has-[textarea:focus]:shadow-[inset_0_0_0_1.5px_var(--muted-foreground)] has-[textarea[aria-invalid=true]]:shadow-[inset_0_0_0_1.5px_var(--destructive)]';

const LOOK_CLASS: Record<
  DictatedLook,
  { box: string; text: string; controls: string }
> = {
  row: {
    box: 'flex flex-col rounded-lg',
    text: 'min-w-0',
    controls:
      'flex min-h-[34px] items-center justify-end gap-[2px] px-[4px] pb-[4px]',
  },
  // The controls ask for a recording's width at all times, and the line breaks
  // before them where the text leaves less: starting to record moves nothing.
  line: {
    box: 'flex flex-wrap items-end rounded-lg',
    text: 'max-w-full min-w-0 grow-[999]',
    controls:
      'flex h-[32px] min-w-0 grow basis-[274px] items-center justify-end gap-[2px] px-[2px]',
  },
};

/** How a field is dictated into. */
export interface FieldDictation {
  /** Names the draft in this window. */
  id: string;
  /** Where the microphone stands in the field; left out, the field's owner draws it. */
  look?: DictatedLook;
  kind?: DictatedFieldKind;
  isKept?: () => boolean;
}

/** Whether a recording has gone under the text. It stays there to its end: words still being corrected would move it back and forth. */
function useStaysBelow(
  text: RefObject<HTMLElement | null>,
  controls: RefObject<HTMLElement | null>,
  phase: DictationPhase | null,
  value: string,
): boolean {
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    if (phase === null) {
      setBelow(false);
    } else if (text.current !== null && controls.current !== null) {
      const { offsetTop, offsetHeight } = text.current;
      if (controls.current.offsetTop >= offsetTop + offsetHeight) {
        setBelow(true);
      }
    }
  }, [text, controls, phase, value]);
  return phase !== null && below;
}

/**
 * A text field with its microphone inside. `children` draws the field, bare
 * when the box around it carries the look; without dictation it draws itself
 * whole, as if this were not here.
 */
export function DictatedField({
  dictation: { id, look, kind, isKept },
  value,
  onChange,
  disabled = false,
  boxClassName,
  children,
}: {
  dictation: FieldDictation & { look: DictatedLook };
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** Over the box, for a field without a frame. */
  boxClassName?: string;
  children: (bare: boolean) => ReactNode;
}): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const view = useFieldDictation({
    id,
    root,
    empty: value === '',
    rewrite: (change) => onChange(change(value)),
    isKept,
    kind,
  });
  const text = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLSpanElement>(null);
  const phase = view?.phase ?? null;
  const staysBelow = useStaysBelow(text, controls, phase, value);
  useRecordingInSight(controls, phase);
  if (view === null) {
    return <>{children(false)}</>;
  }
  const classes = LOOK_CLASS[look];
  const press =
    phase === null ? (
      <DictationButton view={view} disabled={disabled} atInsert />
    ) : (
      <DictationInsertButton
        phase={phase}
        className="size-[28px] rounded-[8px] max-sm:size-[28px] max-sm:rounded-[8px]"
      />
    );
  return (
    <div ref={root}>
      <FieldDictationNotice view={view} />
      <div
        data-slot="dictated-field"
        className={cn(FIELD_BOX_CLASS, classes.box, boxClassName)}>
        <div
          ref={text}
          className={cn(classes.text, staysBelow && 'basis-full')}>
          {children(true)}
        </div>
        <DictationAnnouncer view={view} />
        <span ref={controls} className={classes.controls}>
          {phase === null ? null : <DictationRow phase={phase} />}
          {press}
        </span>
      </div>
      {view.textAtEnd ? <DictationAtEndNote className="pt-[4px]" /> : null}
    </div>
  );
}
