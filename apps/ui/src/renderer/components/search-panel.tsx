import { Search, X } from 'lucide-react';
import type * as React from 'react';
import { type ComponentProps, useEffect } from 'react';

import { EmptyState } from './empty-state';
import { LiveInput } from './live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from './live-value';
import { NoteBox } from './note-box';
import { Spinner } from './ui/spinner';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

/**
 * A search field, a scrolling list of results, and the quote that says WHY a
 * result is one.
 *
 * Extracted when the transcript search became the second place needing all
 * three — the session picker was the first, and had them inline. They are three
 * exports rather than one panel because the arrangement genuinely differs: the
 * picker's field shares a row with an agent chooser, while the transcript's
 * stands alone.
 *
 * What must not differ is the set of STATES the list can be in, which is the
 * part that was worth extracting: loading, unavailable, empty and rows, plus a
 * partial note under them — a second implementation would sooner or later grow
 * four of those and forget the fifth. That set is not particular to SEARCHING,
 * which is why {@link SearchResultList} also draws the changed-files view: any
 * list fetched from somewhere can be loading, unanswerable, empty, or short.
 */

/**
 * A search box's text as a store, for an owner that keeps the search in its own
 * state: the box redraws alone while it is typed, and `onChange` hears every
 * change. A `query` the owner sets from outside replaces the text.
 */
export function useSearchQuery(
  query: string,
  onChange: (query: string) => void,
): LiveValue<string> {
  const text = useOwnLiveValue(query);
  const notify = useLatestCallback(onChange, []);
  useEffect(() => {
    if (text.get() !== query) {
      text.set(query);
    }
  }, [query, text]);
  useEffect(() => text.subscribe(() => notify(text.get())), [notify, text]);
  return text;
}

/**
 * A search box with its magnifier — the caller places it. Its text lives in
 * `query`, so a key redraws this field alone; the list it filters subscribes
 * to `query` itself.
 */
export function SearchField({
  query,
  label,
  placeholder,
  className,
  inputClassName,
  autoFocus,
  clearable = false,
  inputProps,
}: {
  query: LiveValue<string>;
  /** Accessible name — every caller searches something different. */
  label: string;
  placeholder: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  /** Draws a clear button inside the field while it holds text. */
  clearable?: boolean;
  /** What a list of suggestions under the field needs: its keys, focus and combobox attributes. */
  inputProps?: Omit<
    ComponentProps<typeof LiveInput>,
    'text' | 'className' | 'placeholder' | 'autoFocus'
  >;
}): React.JSX.Element {
  const empty = useLiveValueFact(query, (value) => value === '');
  return (
    <label
      data-slot="search-field"
      className={cn('relative flex items-center', className)}>
      <Search
        className="pointer-events-none absolute left-[10px] size-[14px] text-hint"
        aria-hidden="true"
      />
      <LiveInput
        {...inputProps}
        text={query}
        aria-label={label}
        className={cn(
          'bg-card pl-[32px] text-ellipsis shadow-none',
          clearable && 'pr-[30px] max-sm:pr-[36px]',
          inputClassName,
        )}
        placeholder={placeholder}
        autoFocus={autoFocus}
      />
      {clearable && !empty ? (
        <button
          type="button"
          data-slot="search-field-clear"
          title="Clear the search"
          aria-label="Clear the search"
          onClick={() => query.set('')}
          className={cn(
            PHONE_TOUCH_REACH_CLASS,
            'absolute right-[6px] flex size-[20px] items-center justify-center rounded-md text-hint transition-colors duration-fast ease-standard hover:bg-accent hover:text-foreground focus-outline',
          )}>
          <X aria-hidden="true" className="size-[13px]" />
        </button>
      ) : null}
    </label>
  );
}

/**
 * The bordered box the hits scroll in, and the five things it can be showing.
 *
 * `unavailableReason` REPLACES the list — nothing could be searched, so there is
 * no list to qualify — while `partialReason` sits UNDER it, because it is true
 * whether the list is full or empty: a user whose answer is genuinely
 * incomplete would otherwise read a short, correct list as the whole of it.
 * The two are a vocabulary the daemon already speaks on both search routes, so
 * keeping them distinct here is what stops one surface collapsing them.
 */
export function SearchResultList({
  loading,
  loadingLabel,
  unavailableReason,
  partialReason,
  failed = null,
  isEmpty,
  empty,
  children,
  className,
}: {
  loading: boolean;
  loadingLabel: string;
  /** Nothing could be searched at all — replaces the rows. */
  unavailableReason?: string | null;
  /** The rows are real but not all of them — sits under the rows. */
  partialReason?: string | null;
  /** The search did not answer: what went wrong and a way to ask again, in place of the empty state. */
  failed?: React.ReactNode;
  isEmpty: boolean;
  /** What to show when the search ran and matched nothing. */
  empty: React.ReactNode;
  /** The rows, as the caller's own list element. */
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <>
      <div
        className={cn(
          'min-h-[16rem] flex-1 overflow-y-auto rounded-md border border-border',
          className,
        )}>
        {loading ? (
          <div className="flex items-center gap-[8px] p-[16px] text-sm text-muted-foreground">
            <Spinner /> {loadingLabel}
          </div>
        ) : unavailableReason ? (
          <EmptyState>{unavailableReason}</EmptyState>
        ) : isEmpty ? (
          (failed ?? empty)
        ) : (
          children
        )}
      </div>
      {partialReason ? (
        <NoteBox className="shrink-0">{partialReason}</NoteBox>
      ) : null}
    </>
  );
}

/**
 * The matching words, quoted under a hit's own heading.
 *
 * A search matches text in the middle of a conversation while a row's own title
 * is its opening line — so without the quote, a list of correct matches reads
 * as a list of irrelevant ones.
 */
export function SearchSnippet({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="search-snippet"
      className={cn(
        'line-clamp-2 w-full border-l-2 border-border pl-[8px] text-[12px]/[16px] text-muted-foreground italic',
        className,
      )}>
      {children}
    </span>
  );
}
