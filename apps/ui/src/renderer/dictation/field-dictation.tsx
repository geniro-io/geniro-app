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

/**
 * The row of actions under a field: `children` places the microphone among
 * them, and the recording takes the whole row while it goes on.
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
  return (
    <>
      {view?.textAtEnd ? <DictationAtEndNote /> : null}
      <div
        data-slot="field-actions"
        className={cn(
          'flex items-center',
          view !== null && 'min-h-[30px]',
          className,
        )}
        {...props}>
        {view === null ? null : <DictationAnnouncer view={view} />}
        {view !== null && view.phase !== null ? (
          <>
            <DictationRow phase={view.phase} className="-ml-[8px]" />
            <DictationInsertButton phase={view.phase} />
          </>
        ) : (
          children(
            view === null ? null : (
              <DictationButton view={view} disabled={false} />
            ),
          )
        )}
      </div>
    </>
  );
}

/** Where a field with no row of actions under it keeps its microphone. */
export type DictatedLook =
  /** In a row of its own inside the field's box, under the text. */
  | 'row'
  /** At the end of the text's last line: for a field one line tall. A recording that would wrap the text goes under it. */
  | 'line';

const BOX_CLASS =
  'bg-card shadow-[inset_0_0_0_1px_var(--border)] transition-shadow duration-fast ease-standard has-[textarea:focus]:shadow-[inset_0_0_0_1.5px_var(--muted-foreground)] has-[textarea[aria-invalid=true]]:shadow-[inset_0_0_0_1.5px_var(--destructive)]';

/** What the microphone at the end of a line takes of its width. */
const PRESS_WIDTH_CLASS = 'mr-[32px]';

const LOOK_CLASS: Record<DictatedLook, string> = {
  row: 'flex flex-col rounded-lg',
  line: 'flex items-end rounded-lg',
};

const CONTROLS_CLASS: Record<DictatedLook, string> = {
  row: 'flex min-h-[34px] items-center justify-end gap-[2px] px-[4px] pb-[4px]',
  line: 'flex h-[32px] shrink-0 items-center gap-[2px] px-[2px]',
};

/** A recording beside the text keeps one width while it waits, records and transcribes, so the text beside it stays as it is. */
const RECORDING_WIDTH_CLASS = 'min-w-[274px]';

/** The buttons a card keeps at its foot stand over what scrolls under them. */
const ABOVE_FOOT_CLASS = 'scroll-mb-[60px]';

/** How a field is dictated into. */
export interface FieldDictation {
  /** Names the draft in this window. */
  id: string;
  /** Where the microphone stands in the field; left out, the field's owner draws it. */
  look?: DictatedLook;
  kind?: DictatedFieldKind;
  isKept?: () => boolean;
}

/** Whether the text, or the placeholder standing in for it, takes more than one line. */
function wraps(field: HTMLTextAreaElement): boolean {
  const { lineHeight, paddingTop, paddingBottom } = getComputedStyle(field);
  const text =
    field.clientHeight -
    Number.parseFloat(paddingTop) -
    Number.parseFloat(paddingBottom);
  return text >= 2 * Number.parseFloat(lineHeight);
}

/** Whether a recording has gone under the text. It stays there to its end: words still being corrected would move it back and forth. */
function useRecordsBelow(
  root: RefObject<HTMLElement | null>,
  phase: DictationPhase | null,
  value: string,
): boolean {
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const field = root.current?.querySelector('textarea') ?? null;
    if (phase === null) {
      setBelow(false);
    } else if (field !== null && wraps(field)) {
      setBelow(true);
    }
  }, [root, phase, value]);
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
  const below = useRecordsBelow(
    root,
    look === 'line' && view !== null ? view.phase : null,
    value,
  );
  const controls = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (below && root.current?.contains(document.activeElement)) {
      controls.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [below, value]);
  if (view === null) {
    return <>{children(false)}</>;
  }
  const { phase } = view;
  const drawn = below ? 'row' : look;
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
        data-look={drawn}
        className={cn(BOX_CLASS, LOOK_CLASS[drawn], boxClassName)}>
        <div className={cn('min-w-0 flex-1', below && PRESS_WIDTH_CLASS)}>
          {children(true)}
        </div>
        <DictationAnnouncer view={view} />
        <span
          ref={controls}
          className={cn(
            CONTROLS_CLASS[drawn],
            ABOVE_FOOT_CLASS,
            drawn === 'line' && phase !== null && RECORDING_WIDTH_CLASS,
          )}>
          {phase === null ? null : <DictationRow phase={phase} />}
          {press}
        </span>
      </div>
      {view.textAtEnd ? <DictationAtEndNote className="pt-[4px]" /> : null}
    </div>
  );
}
