import { cva, type VariantProps } from 'class-variance-authority';
import { TriangleAlert } from 'lucide-react';
import { Fragment } from 'react';

import { CodeText } from '../components/code-text';
import { CopyButton } from '../components/copy-button';
import { Button } from '../components/ui/button';
import { FoldChevron } from '../components/ui/fold-chevron';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useThreadFlag } from './thread-ui-memory';

/**
 * A click-expandable transcript row: collapsed it shows a caption and the first
 * line of the message, expanded it shows the full text verbatim (monospace,
 * wrap-preserved).
 *
 * ONE component with three tones rather than three components, because the shape
 * is the same wherever a row carries more text than the transcript should spend
 * on it — and the uses are one behavioural change away from drifting apart
 * (the disclosure wiring, the preview, the expanded body):
 *
 * - `destructive` — something went wrong (`error` items, the daemon's own
 *   `system` advisories). A full-width red panel that claims attention, and the
 *   row may offer the one known cure.
 * - `warning` — something the user CHOSE did not apply, and the turn ran anyway:
 *   a model with no `max` effort, a session mode the agent does not offer. It
 *   needs to be seen (the run is not doing what they asked) and it must not read
 *   as a failure, which is the whole report — a declined effort setting shown in
 *   the red panel above got sent in as "a strange error … and then it carried on
 *   working". Same panel shape as `destructive`, in the palette's amber, which
 *   the call rows already use for "this is a different KIND of thing" rather
 *   than for "this is broken".
 * - `muted` — long text the CLI wrote that geniro is only relaying, the
 *   compaction summary being the case it exists for. It renders as the
 *   transcript's SYSTEM line and nothing more: the same centred, small, quiet
 *   text as `MessageBubble`'s `note` variant — "✓ done · $1.3306" is its
 *   neighbour and its model — with a chevron to say it opens. Quiet because a
 *   summary is not an advisory: dressing relayed prose in the failure chrome told
 *   the user geniro was reporting a problem, and giving it a border, a fill or an
 *   italic of its own made it a THING in the conversation rather than a note in
 *   the margin.
 */
const rowVariants = cva('flex min-w-0 flex-col [&_svg]:shrink-0', {
  variants: {
    tone: {
      destructive:
        'w-full rounded-xl border border-destructive/30 bg-destructive/10 text-sm text-destructive',
      warning:
        'w-full rounded-xl border border-warning/30 bg-warning/10 text-sm text-warning',
      // The `note` variant's own classes, deliberately restated rather than
      // composed: `MessageBubble` cannot host this row (a note is a plain
      // container, and the disclosure needs the button/body split), so the ONE
      // thing that keeps them looking alike is that these read the same.
      muted: 'max-w-full self-center py-1 text-xs text-muted-foreground',
    },
  },
  defaultVariants: { tone: 'destructive' },
});

export type DisclosureTone = NonNullable<
  VariantProps<typeof rowVariants>['tone']
>;

type Recovery = {
  label: string;
  icon: React.ReactNode;
  title: string;
  onClick: () => void;
};

/** A failure the user is asked to act on: the attention tint, what it is, and its one press. */
export function SignInProblem({
  action,
  stackOnPhone = false,
  title,
  children,
}: {
  action: React.ReactNode;
  /** A phone gives a long explanation the whole width, the press under it. */
  stackOnPhone?: boolean;
  title?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-role="error"
      className={cn(
        'flex w-full min-w-0 items-center gap-[10px] rounded-xl bg-attention-soft px-[14px] py-[10px] text-sm text-foreground',
        stackOnPhone && 'max-sm:flex-wrap',
      )}>
      <TriangleAlert
        aria-hidden="true"
        className="size-[14px] shrink-0 text-attention"
      />
      <div
        title={title}
        className={cn(
          'min-w-0 flex-1 break-words text-[13px]',
          stackOnPhone && 'max-sm:basis-[calc(100%-24px)]',
        )}>
        {children}
      </div>
      {action}
    </div>
  );
}

/**
 * A failure as the one tinted block of the transcript: a crimson glyph, the
 * first line in ink, the rest of the message beneath it, then the cure and a
 * fold for the details. A sign-in problem wears the attention tint instead,
 * since the user is asked to act on it and nothing failed.
 */
function FailureBlock({
  caption,
  message,
  detail,
  facts,
  copyText,
  recovery,
  action,
  open,
  onToggle,
}: {
  caption: string;
  message: string;
  detail?: string;
  facts: readonly { label: string; value: string }[];
  copyText?: string;
  recovery?: Recovery;
  action?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const signIn = recovery?.label === 'Sign in';
  const retry = recovery?.label === 'Retry';
  const [firstLine = ''] = message.split('\n');
  const headline = detail ?? firstLine;
  if (signIn && recovery) {
    return (
      <SignInProblem
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            title={recovery.title}
            onClick={recovery.onClick}>
            {recovery.icon}
            {recovery.label}
          </Button>
        }>
        <CodeText text={headline} />
      </SignInProblem>
    );
  }
  return (
    <div
      data-role="error"
      className={cn(
        'flex w-full min-w-0 flex-col gap-1.5 rounded-xl px-[14px] py-[11px] text-sm text-foreground',
        signIn ? 'bg-attention-soft' : 'bg-destructive-soft',
      )}>
      {caption === 'error' ? null : (
        <span className="text-[11px] text-hint">{caption}</span>
      )}
      <div className="flex min-w-0 items-start gap-[8px]">
        <TriangleAlert
          aria-hidden="true"
          className={cn(
            'mt-[2px] size-[14px] shrink-0',
            signIn ? 'text-attention' : 'text-destructive',
          )}
        />
        <span
          className={cn(
            'min-w-0 break-words text-[13px] font-medium',
            !signIn && 'text-destructive',
          )}>
          <CodeText text={headline} />
        </span>
      </div>
      {action ? <div className="pl-[22px]">{action}</div> : null}
      {retry ? (
        <p
          data-slot="error-note"
          className="m-0 pl-[22px] text-[12px] text-muted-foreground">
          The conversation is kept. Retry carries on from this point.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-[12px] pl-[22px]">
        {recovery ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            title={recovery.title}
            onClick={recovery.onClick}>
            {recovery.icon}
            {recovery.label}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="link"
          size="sm"
          aria-expanded={open}
          onClick={onToggle}
          className="h-auto p-0 text-[12px] text-muted-foreground hover:text-foreground">
          {open ? 'Hide details' : 'Show details'}
        </Button>
      </div>
      {open && facts.length > 0 ? (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 pl-[22px] font-mono text-xs">
          {facts.map((fact) => (
            <Fragment key={fact.label}>
              <dt className="opacity-70">{fact.label}</dt>
              <dd className="m-0 min-w-0 wrap-anywhere">{fact.value}</dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
      {open ? (
        <div className="flex min-w-0 items-start gap-2 pl-[22px]">
          <pre className="m-0 min-w-0 flex-1 overflow-x-auto font-mono text-xs break-words whitespace-pre-wrap">
            {message}
          </pre>
          {copyText !== undefined ? (
            <CopyButton
              text={copyText}
              label="Copy the error report"
              className="shrink-0"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A `- ` list item: its wrapped lines hang under its text, not its marker. */
const LIST_ITEM = /^- /;

/**
 * The message one block per line, so a wrapped list item continues under its
 * own text and never reads as the next item.
 */
function MessageLines({ message }: { message: string }): React.JSX.Element {
  return (
    <>
      {message.split('\n').map((line, index) => (
        <span
          key={index}
          data-slot={LIST_ITEM.test(line) ? 'list-item' : undefined}
          className={cn(
            'block min-h-[1lh]',
            LIST_ITEM.test(line) && 'pl-[2ch] -indent-[2ch]',
          )}>
          {line}
        </span>
      ))}
    </>
  );
}

export function DisclosureRow({
  caption,
  message,
  tone = 'destructive',
  detail,
  facts = [],
  copyText,
  recovery,
  action,
  memoryKey,
}: {
  /** Where the fold is remembered within the thread — the row's item id. */
  memoryKey?: string;
  /** Row caption, e.g. "flaky · error" or "conversation compacted". */
  caption: string;
  message: string;
  /** Which of the three tones above. Defaults to the failure one. */
  tone?: DisclosureTone;
  /**
   * A short fact about the message, shown INSTEAD of its first line when the row
   * is collapsed — what the compaction did to the context window, say.
   *
   * It replaces the preview rather than joining it because the preview exists to
   * hint at text nobody has read yet; when the row can state what happened, that
   * is the more useful half and a truncated preview beside it only crowds the
   * line.
   */
  detail?: string;
  /**
   * What the failure reported about ITSELF — a code, an HTTP status, the
   * provider's request id (`chats/error-payload.ts` → `errorFactsOf`).
   *
   * Shown INSIDE the expanded body rather than on the collapsed line: the
   * sentence is what a reader recognises the failure by, and a row that led
   * with `404 · req_011Ce…` would push it off a 260px-narrower transcript. The
   * whole reason they are here at all is that a failure used to reach the user
   * as one line of prose with nothing in it anyone could act on or quote.
   */
  facts?: readonly { label: string; value: string }[];
  /**
   * The failure as one block of text, for the clipboard — offered only when a
   * caller has one to give. Copying is the point of the detail rather than a
   * convenience on top of it: what a user does with an error is hand it to
   * somebody, and retyping a request id off a screenshot is where that stops.
   */
  copyText?: string;
  /**
   * What the user can DO about this failure, when there is something.
   *
   * On the row rather than off in the chrome because this is where the user
   * meets the problem: an expired session rendered as a stack trace, with the
   * fix two screens away, is the gap this closes. Omitted for every failure
   * with no offered recovery.
   *
   * GENERIC — `{label, icon, title, onClick}` — because there is more than one
   * cure (reopening a conversation after a failed turn, signing a lapsed CLI
   * session back in). The icon arrives WITH the action, so the row cannot draw
   * a sign-in glyph over a cure that is not one; and the caller owns the
   * wording, since only it knows which recovery this is.
   *
   * `title` says what now HAPPENS rather than naming the control again — the
   * one thing a hover can add to a button that already carries a label.
   */
  recovery?: {
    label: string;
    icon: React.ReactNode;
    title: string;
    onClick: () => void;
  };
  /** A cure that needs more than one button, under the failure's headline. */
  action?: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, false);
  if (tone === 'destructive') {
    return (
      <FailureBlock
        caption={caption}
        message={message}
        detail={detail}
        facts={facts}
        copyText={copyText}
        recovery={recovery}
        action={action}
        open={open}
        onToggle={() => setOpen((v) => !v)}
      />
    );
  }
  const firstLine = message.split('\n', 1)[0] ?? '';
  const quiet = tone === 'muted';
  return (
    <div
      // The failure tone keeps `error`, which is what the transcript's own specs
      // query for it; the quiet tone is a `system` row and says so, so a test can
      // tell a relayed summary from an advisory without reading its classes. A
      // `warning` gets its own value for the same reason — a degrade that stayed
      // `error` here would be indistinguishable to a test from the failure this
      // tone exists to stop it looking like.
      data-role={quiet ? 'system' : tone === 'warning' ? 'warning' : 'error'}
      className={cn(rowVariants({ tone }))}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={open ? 'Hide details' : 'Show full details'}
        className={cn(
          'flex w-full items-center gap-1.5 text-left',
          // CENTRED, so opening the row does not move its own header. Expanded,
          // the body takes the full column width and the container grows with it
          // — a left-aligned header then slid from the middle of the transcript
          // to its left edge, and the line the user pressed was no longer under
          // the pointer that pressed it.
          quiet && cn('justify-center', PHONE_TOUCH_REACH_TALL_CLASS),
          quiet
            ? // No padding, no fill, no italic — a system line, indistinguishable
              // from the plain notes around it until you point at it. Hover moves
              // the TEXT colour rather than painting a pill behind it: a pill is
              // a control, and this row must read as prose that happens to open.
              //
              // `text-xs font-normal` is NOT redundant with the container's:
              // `global.css` gives every `button` the BASE size and medium weight
              // (15px/500), and an element's own rule beats what it would inherit
              // — so the row rendered a size and a weight above the "✓ done" note
              // it is meant to be indistinguishable from. Measured in the running
              // app: 15px/500 on the button against 11.25px/400 on the note.
              'text-xs font-normal hover:text-foreground'
            : 'px-3 py-2',
        )}>
        {quiet ? null : (
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        <span
          className={cn(
            quiet && detail !== undefined
              ? 'min-w-0 truncate'
              : 'max-w-[80%] shrink-0 truncate',
            // The advisory's caption is a LABEL on a panel; the quiet row's is
            // the sentence itself, and uppercase small-caps beside the plain
            // notes around it read as a different kind of row.
            quiet
              ? null
              : 'text-[11px] font-medium uppercase tracking-wide opacity-70',
          )}>
          {caption}
        </span>
        {detail !== undefined ? (
          <span
            className={cn(
              quiet ? 'shrink-0 whitespace-nowrap' : 'min-w-0 flex-1 text-xs',
            )}>
            {quiet ? `· ${detail}` : detail}
          </span>
        ) : !open ? (
          <span
            className={cn(
              'min-w-0 truncate',
              quiet ? 'max-w-[40ch]' : 'flex-1 text-xs',
            )}>
            {quiet ? `· ${firstLine}` : firstLine}
          </span>
        ) : (
          <span className={cn('min-w-0', quiet ? null : 'flex-1')} />
        )}
        {/* Not pushed to the far edge on the quiet row: it belongs beside the
            words, and expanded — where the row is as wide as the transcript —
            `ml-auto` would leave it stranded a column away from them. */}
        <FoldChevron open={open} className="size-3.5" />
      </button>
      {open && facts.length > 0 ? (
        // A definition list, not prose: every row is `label: value`, and the
        // values are ids and numbers that must stay selectable and unwrapped.
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-3 pb-2 font-mono text-xs">
          {facts.map((fact) => (
            <Fragment key={fact.label}>
              <dt className="opacity-70">{fact.label}</dt>
              <dd className="m-0 min-w-0 wrap-anywhere">{fact.value}</dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
      {open ? (
        // The copy control rides ALONGSIDE the message rather than under it.
        // Given a row of its own it reserved a full band of empty panel below
        // the last line — a lone icon floating in blank fill, which is the
        // reported "strange padding": on a three-line failure the card's bottom
        // third said nothing at all. It stays a SIBLING of the toggle button
        // (a button inside a button is invalid, and the click would fold the
        // row away on its way out) — it has simply stopped needing its own row
        // to be a sibling.
        <div
          className={cn(
            'flex min-w-0 items-start gap-2',
            quiet ? null : 'px-3 pb-2.5',
          )}>
          <pre
            className={cn(
              // `break-words`, not `break-all`: this body carries prose as
              // often as it carries a path, and `break-all` splits at whatever
              // character the line ran out on — the abort sentence wrapped as
              // "interrupted rat / her than refused". `break-words` still
              // breaks a token too long to fit (an id, a URL), which is the
              // only thing `break-all` was here for.
              'm-0 min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs',
              // Expanded, the quiet row has to become readable — centred prose
              // one line wide would be unreadable — so the body takes a surface
              // of its own while the collapsed row keeps none.
              quiet
                ? 'mt-1 max-h-[50vh] overflow-y-auto rounded-lg bg-muted/40 px-3 py-2'
                : null,
            )}>
            <MessageLines message={message} />
          </pre>
          {copyText !== undefined ? (
            <CopyButton
              text={copyText}
              label="Copy the error report"
              className="shrink-0"
            />
          ) : null}
        </div>
      ) : null}
      {recovery ? (
        // A SIBLING of the expand button, never inside it: a button nested in a
        // button is invalid, and the click would toggle the row on its way out.
        // Shown collapsed as well as expanded — the cure is the point of the
        // row, and hiding it behind a disclosure is where it was already.
        <div className="flex px-3 pb-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            title={recovery.title}
            onClick={recovery.onClick}>
            {recovery.icon}
            {recovery.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
