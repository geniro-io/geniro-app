import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import { LiveInput } from '../components/live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { TaskLabel, TaskLabelRemove } from './task-chip';
import { labelDotClass } from './task-labels';

/**
 * The daemon's own bounds (`TASK_LABEL_MAX` / `TASK_LABELS_MAX` in
 * `v1/tasks/tasks.types.ts`), restated here so the field cannot offer what the
 * route would refuse — a 21st label is a red banner, not a validation message.
 */
const LABEL_MAX = 40;
const LABELS_MAX = 20;

/**
 * How many of the board's existing labels are offered at once.
 *
 * A bound rather than a scroller: the row sits inside a property row that
 * already wraps, so an unbounded list would push the description off the panel
 * on a board with fifty labels. Typing narrows the set, which is the way past
 * the cap — and the count says how many are being withheld, so a label that is
 * there but not shown does not read as one that does not exist.
 */
const SUGGESTIONS_MAX = 8;

export function LabelEditor({
  labels,
  suggestions = [],
  onChange,
  alwaysAdding = false,
}: {
  labels: string[];
  /**
   * Every label already in use on this board, so a second card can be given one
   * by pressing it rather than by remembering how it was spelled.
   *
   * Free text is still the primary input — this is a shortcut onto the set that
   * exists, not a closed vocabulary, since the first card to carry a label has
   * to be able to invent it.
   */
  suggestions?: readonly string[];
  onChange: (next: string[]) => void;
  /** A menu that is opened to pick: the field and the existing labels are there at once, not behind "+ Label". */
  alwaysAdding?: boolean;
}): React.JSX.Element {
  const [pressed, setAdding] = useState(false);
  const typing = (alwaysAdding || pressed) && labels.length < LABELS_MAX;
  const draft = useOwnLiveValue('');
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const add = (value: string): void => {
    // Silently ignoring a duplicate rather than refusing it: the label is
    // already on the task, so the user's intent is already satisfied and an
    // error would be about bookkeeping rather than about anything they wanted.
    if (value !== '' && !labels.includes(value)) {
      onChange([...labels, value]);
    }
  };

  const commit = (): void => {
    const value = draft.get().trim();
    draft.set('');
    setAdding(false);
    add(value);
  };

  return (
    <div
      ref={root}
      className="flex min-w-0 flex-wrap items-center gap-[8px] max-sm:gap-y-[20px]"
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          !typing ||
          (alwaysAdding && draft.get() === '')
        ) {
          return;
        }
        // Escape ABANDONS rather than commits — the blur that follows would
        // otherwise add the very label the user just backed out of.
        //
        // And it is CONSUMED, as `menu.tsx`'s `consume()` does: this editor
        // sits inside the New task dialog and the task popup, both of which
        // close on Escape, so unconsumed, backing out of one label would close
        // the whole form around it — draft and all.
        event.preventDefault();
        event.stopPropagation();
        // A focused suggestion can leave the row once the filter is cleared.
        field.current?.focus();
        draft.set('');
        setAdding(false);
      }}>
      {labels.length > 0 || typing ? null : (
        <span className="text-hint">None</span>
      )}
      {labels.map((label) => (
        // The SAME pill the card draws (`task-label.tsx`), plus the one thing
        // an editor adds. Two renderings of one label is how the panel came to
        // show a grey bordered chip for something the board showed as a
        // coloured dot.
        //
        // The `[&_button]` class is the escape hatch `global.css` documents:
        // it gives every bare button an explicit font-size, which outranks an
        // ancestor's, so the × would otherwise sit at base size inside a chip
        // sized for small text.
        <TaskLabel key={label} label={label} className="[&_button]:text-[11px]">
          <TaskLabelRemove
            label={label}
            onRemove={() => {
              onChange(labels.filter((row) => row !== label));
            }}
          />
        </TaskLabel>
      ))}

      {labels.length >= LABELS_MAX ? null : typing ? (
        <LiveInput
          ref={field}
          text={draft}
          autoFocus={!alwaysAdding}
          maxLength={LABEL_MAX}
          aria-label="New label"
          placeholder="Add a label"
          className="w-[150px]"
          onBlur={(event) => {
            // Tab onto a suggestion or a chip's × is not leaving the editor.
            if (!root.current?.contains(event.relatedTarget)) {
              commit();
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
        />
      ) : (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Add a label"
          title="Add a label"
          className={PHONE_TOUCH_REACH_CLASS}
          onClick={() => {
            setAdding(true);
          }}>
          <Plus className="size-[14px]" aria-hidden />
        </Button>
      )}

      {/* The labels this board already uses, offered only while adding — a
          permanent row of them would be noise on every card, and the moment a
          user wants one is the moment they reached for `+ Label`.
          `w-full` puts them on their own line: the parent wraps, so without it
          they trail the input and the group reads as more of the card's own
          labels rather than as a set to choose from. */}
      {typing ? (
        <LabelSuggestions
          labels={labels}
          suggestions={suggestions}
          draft={draft}
          onPick={(label, hadFocus) => {
            add(label);
            draft.set('');
            // The pressed suggestion leaves the row and would take focus along.
            if (hadFocus) {
              field.current?.focus();
            }
          }}
        />
      ) : null}
    </div>
  );
}

function LabelSuggestions({
  labels,
  suggestions,
  draft,
  onPick,
}: {
  labels: readonly string[];
  suggestions: readonly string[];
  draft: LiveValue<string>;
  onPick: (label: string, hadFocus: boolean) => void;
}): React.JSX.Element | null {
  const needle = useLiveValueFact(draft, (text) => text.trim().toLowerCase());
  const offered = suggestions.filter(
    (label) =>
      !labels.includes(label) &&
      (needle === '' || label.toLowerCase().includes(needle)),
  );
  const shown = offered.slice(0, SUGGESTIONS_MAX);
  if (shown.length === 0) {
    return null;
  }
  return (
    <div className="flex w-full flex-wrap items-center gap-[6px] pt-[4px] max-sm:gap-[10px]">
      <span className="w-full text-[12px] text-hint max-sm:text-[13px]">
        Used in this project
      </span>
      {shown.map((label) => (
        <button
          key={label}
          type="button"
          aria-label={`Add label ${label}`}
          className="flex items-center gap-1.5 rounded-full border border-dashed border-border py-0.5 pr-2 pl-2 text-[12.5px] text-muted-foreground transition-colors focus-outline is-hover:border-solid is-hover:bg-accent is-hover:text-foreground max-sm:min-h-[34px] max-sm:px-[12px] max-sm:text-[14px]"
          // A press keeps focus where it was, so several can be picked in a row
          // and a tap raises no keyboard. WebKit focuses no button on a press,
          // so the field's blur would commit and unmount this before its click.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={(event) => {
            onPick(label, document.activeElement === event.currentTarget);
          }}>
          <span
            className={cn('size-2 shrink-0 rounded-full', labelDotClass(label))}
            aria-hidden
          />
          {label}
        </button>
      ))}
      {offered.length > shown.length ? (
        // Said out loud, so a label that exists but is not on screen does
        // not read as one that does not exist — typing narrows the set.
        <span className="text-[12px] text-muted-foreground max-sm:text-[13px]">
          +{offered.length - shown.length} more — keep typing
        </span>
      ) : null}
    </div>
  );
}
