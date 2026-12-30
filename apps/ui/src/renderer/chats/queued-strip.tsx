import { Clock, GripVertical, Pause, Pencil, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { LiveTextarea } from '../components/live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import {
  DictatedActions,
  FIELD_KINDS,
  FieldDictationNotice,
  useFieldDictation,
} from '../dictation/field-dictation';
import { goesByItself } from './queued-message-store';
import {
  SHELF_ACTION_CLASS,
  SHELF_LABEL_CLASS,
  SHELF_STATIC_COUNTER_CLASS,
  shelfChip,
} from './shelf-chip';
import { useShelfCompact } from './shelf-fit';
import { ShelfFoldable } from './shelf-foldable';
import type { SteerOutcomes } from './use-message-queue';

/**
 * One message waiting to go out — text plus however many images rode with it.
 * Structural only: the wire shape of an image belongs to the caller.
 *
 * `id` is the caller's stable handle on the entry. Every control here reports
 * it back rather than a position, because the queue drains on its own: an index
 * captured when the row rendered can address a different message by the time
 * the user clicks it.
 */
export interface QueuedStripMessage {
  id: string;
  clientMessageId?: string;
  text: string;
  images: readonly unknown[];
  /** How many of its pictures a reload lost: the row says so, and waits to be sent by hand. */
  lostImages?: number;
  /** Its first wording was already delivered: the row says so, and waits to be sent by hand. */
  firstSent?: true;
}

/** `QueueSummary`'s `flowingNote` over a queue that only its open editor holds. */
export const DUE_ONCE_EDITED_NOTE =
  'the next goes out as soon as you save or cancel your edit';

/** `postingIds` for a caller that never reports one — one instance, not one per render. */
const NONE_POSTING: ReadonlySet<string> = new Set();

/** `steerOutcomes` for a caller that has no Send-now outcomes to report. */
const NO_OUTCOMES: SteerOutcomes = new Map();

/**
 * The queue strip above the composer: what the user has written that the agent
 * has NOT been given yet.
 *
 * **Why a queue at all, when claude can take a message mid-turn.** It can, and
 * the composer used to use that unconditionally — every follow-up went straight
 * into the running turn. That is the behaviour this replaced: a second thought
 * typed while the agent worked landed in its context at the next tool boundary,
 * so a message meant as "do this next" silently redirected the turn in flight,
 * and there was no moment at which the user could still change their mind. The
 * message is now HELD here and promoted to a real transcript bubble at the
 * moment it is POSTed — never earlier, and never on a guess about when the CLI
 * consumed it. (Prior art: Omnigent's `docs/QUEUE_STEER_DESIGN.md` rejects
 * consume-detection outright as unverifiable across harnesses.)
 *
 * Mid-turn delivery is therefore not gone, it is OPT-IN: that is `onSteer`.
 * Whether the run's CLI has any such channel is the daemon's answer
 * (`GET /v1/capabilities` → `followUps`), passed in as
 * `steerUnavailableReason` — never decided here by agent name. A CLI without
 * one gets the control inert carrying its own sentence, because a queued
 * message that cannot jump the turn is still going out and the user deserves
 * to know it is waiting rather than stuck.
 *
 * **And the automatic half is itself opt-out** (`paused`): the queue can be
 * held, so that what leaves it is only ever a press. That is a different
 * question from `onSteer`'s — steering asks WHEN a message reaches the agent
 * relative to the turn in flight, pausing asks whether the queue advances at
 * all without being asked — which is why the two controls coexist rather than
 * one covering the other.
 */
export function QueuedStrip({
  messages,
  paused,
  turnInFlight,
  steerUnavailableReason,
  steerInterrupts = false,
  steerOutcomes = NO_OUTCOMES,
  onEdit,
  onEditing,
  onRemove,
  onReorder,
  onSteer,
  advancing = true,
  dueOnceEdited = false,
  awaitsAnswer = false,
  postingIds = NONE_POSTING,
  failedId = null,
}: {
  messages: readonly QueuedStripMessage[];
  /**
   * The queue is HELD: nothing leaves it until the user releases a message.
   *
   * The default is off, and the strip says which mode it is in either way —
   * "waiting" and "held" look identical on a row, and the difference is the
   * whole question a reader has about a queue.
   */
  paused: boolean;
  /**
   * Whether a turn is running right now.
   *
   * Send-now means two different things across that line, which is why the
   * strip has to be told rather than inferring it from `steerUnavailableReason`
   * being set: with a turn in flight the message is handed to a CLI mid-turn,
   * which not every CLI has a channel for; with none, it simply starts the next
   * turn — something every CLI can do. Without this, a paused queue on an agent
   * that takes no mid-turn message had its release control permanently inert,
   * i.e. no way out of the pause at all.
   */
  turnInFlight: boolean;
  /**
   * Why this run's CLI cannot be handed a message mid-turn, or null when it
   * can. Straight off the daemon's capability report.
   */
  steerUnavailableReason: string | null;
  /**
   * Whether sending it now STOPS what the agent is currently doing — the
   * daemon's answer, per CLI.
   *
   * It changes only the sentence on the control, and that is the whole point:
   * on claude the message joins the running turn and nothing is lost, while
   * cursor's channel is a second prompt that cancels the first, so a press
   * there throws away the tool call in flight. Offering both under one label
   * would make the control lie to one of the two, and the moment to say which
   * is BEFORE the press — there is nothing to undo after it.
   */
  steerInterrupts?: boolean;
  /**
   * What became of each row's Send-now, by entry id. Both states exist because
   * the press was otherwise SILENT: the POST takes a moment (`sending`), and
   * the daemon may refuse it outright (`held`) — a refusal the caller
   * deliberately does not raise as an error, since the message stays queued
   * and goes out when the turn ends.
   */
  steerOutcomes?: SteerOutcomes;
  /** Commit new text for the entry with this id. */
  onEdit: (id: string, text: string) => void;
  /** The entry whose editor is open, or null once it is closed. */
  onEditing?: (id: string | null) => void;
  onRemove: (id: string) => void;
  /** Send the entry with this id into the turn already running. */
  onSteer: (id: string) => void;
  /**
   * Move `id` to where `overId` currently sits.
   *
   * By ID on both sides, like every other control here and for the same
   * reason: the queue drains on its own, so an index captured when the row
   * rendered can address a different message by the time the pointer reaches
   * it. A no-op when either id has already gone out.
   */
  onReorder: (id: string, overId: string) => void;
  /**
   * Whether anything but the user will release the head — a running turn,
   * whose ending sends the next. False when nothing is running: after a Stop
   * (which deliberately releases nothing), after a send that failed, and in
   * every other stretch where the queue stands with no turn behind it.
   *
   * `sends next` is a PROMISE, and with nothing running
   * neither is kept — so the strip must not make them after a Stop, over a
   * queue that will sit there until the user acts. Such a queue reads as
   * waiting for the user, the way a paused one does. Defaults to true for a
   * caller whose queue moves on a schedule of its own.
   */
  advancing?: boolean;
  /** The head's turn came while its editor was open: closing the editor sends it. */
  dueOnceEdited?: boolean;
  /** A card waits on the user: the head goes out after its answer, turn running or not. */
  awaitsAnswer?: boolean;
  /**
   * The rows whose send is in the air right now. Such a row says so, and its
   * Edit and Remove are withheld: the POST already carries its text, so an
   * edit or a removal made now would be overtaken by the original landing
   * anyway — which is exactly what happened while the strip could not tell.
   */
  postingIds?: ReadonlySet<string>;
  /** The row whose send failed and stopped the queue: it says so and offers Retry. */
  failedId?: string | null;
}): React.JSX.Element | null {
  const [editingId, setEditingId] = useState<string | null>(null);
  const draft = useOwnLiveValue('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [explainedId, setExplainedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  /** The whole text is selected because the editor opened so, not by the user. */
  const openingSelection = useRef(false);
  const voice = useFieldDictation({
    id: editingId === null ? null : `queue:${editingId}`,
    root: editorRef,
    empty: useLiveValueFact(draft, (text) => text === ''),
    rewrite: draft.set,
    appends: () => openingSelection.current,
    kind: FIELD_KINDS.edit,
  });
  // The daemon's reason is about the MID-TURN channel, so it can only block a
  // press that would use one. With no turn running, Send-now is an ordinary
  // turn start.
  const steerBlocked = turnInFlight && steerUnavailableReason !== null;
  // Nothing will release the head by itself: paused, or with no turn running
  // whose ending would. Both read the same on a row, so they are drawn alike.
  const waitsForUser = paused || (!advancing && !awaitsAnswer);
  const headNote = awaitsAnswer
    ? 'kept — a card is waiting for you'
    : 'sends when the turn ends';

  useEffect(() => {
    if (!steerBlocked) {
      setExplainedId(null);
    }
  }, [steerBlocked]);

  useEffect(() => {
    if (editingId !== null) {
      inputRef.current?.focus();
      inputRef.current?.select();
      openingSelection.current = true;
    }
  }, [editingId]);

  useEffect(() => {
    onEditing?.(editingId);
    return () => onEditing?.(null);
  }, [editingId, onEditing]);

  // The queue drains on its own, so the row being edited can be sent out from
  // under the editor. Close when the entry itself leaves — keying on the id
  // rather than on `messages.length` means an unrelated row being removed no
  // longer throws away a draft the user is still typing.
  const editingGone =
    editingId !== null && !messages.some((message) => message.id === editingId);
  useEffect(() => {
    if (editingGone) {
      setEditingId(null);
    }
  }, [editingGone]);

  if (messages.length === 0) {
    return null;
  }

  const commit = (id: string): void => {
    const text = draft.get().trim();
    // An empty edit is a cancel, not a delete: removal is its own control, and
    // silently dropping the entry here would destroy an attachment that rode
    // with it. The original text stays.
    if (text.length > 0) {
      onEdit(id, text);
    }
    setEditingId(null);
  };

  const headId = messages.find(goesByItself)?.id;

  return (
    // `role="group"` is what makes the label below stick: ARIA ignores an
    // accessible name on a generic element.
    <div
      role="group"
      aria-label="Queued messages"
      data-slot="queued-rows"
      className="@container/queue flex min-w-0 flex-col">
      {messages.map((message, index) => {
        const imageCount = message.images.length;
        const lostCount = message.lostImages ?? 0;
        const drawnCount = imageCount || lostCount;
        const label =
          message.text ||
          (drawnCount === 1 ? '1 image' : `${drawnCount} images`);
        const nothingLeft = message.text === '' && imageCount === 0;
        const lostNote =
          lostCount === 0
            ? null
            : `${lostCount === 1 ? 'Its picture was' : 'Its pictures were'} too large to keep when the page reloaded. ${
                nothingLeft
                  ? 'Remove it and attach the picture again.'
                  : 'Send it without, or remove it and write it again.'
              }`;
        const firstSentNote = message.firstSent
          ? 'Your first version was already delivered. Send now sends this one as a second message.'
          : null;
        const waitNote =
          [firstSentNote, lostNote].filter((note) => note !== null).join(' ') ||
          null;
        const position = index + 1;
        const isHead = message.id === headId;
        const rowWaits = waitsForUser || !goesByItself(message);
        // A POST in the air reads exactly as a Send-now in progress does —
        // which it may well be — so it takes that state's word and outranks
        // whatever the press last reported.
        const posting = postingIds.has(message.id);
        const outcome = steerOutcomes.get(message.id);
        const steer = posting ? 'sending' : (outcome?.state ?? null);
        const failed = !posting && message.id === failedId;
        // What is happening to THIS row outranks the text and the image count.
        const stated = steer !== null || failed;
        const sendWord = failed ? 'Retry' : 'Send now';
        const heldReason = steer === 'held' ? (outcome?.reason ?? null) : null;
        // Pressed while the agent has no mid-turn channel: the reason is
        // drawn on the row, since a phone shows no tooltip.
        const blockedReason =
          steerBlocked && explainedId === message.id
            ? steerUnavailableReason
            : null;
        // A refusal answers for the turn that gave it; pressing again in that
        // turn would only hear it again.
        const refusal = turnInFlight ? heldReason : null;
        return (
          <div
            key={message.id}
            data-slot="queued-message"
            data-queued-client-id={message.clientMessageId ?? message.id}
            // Dragged to reorder — REPORTED as "я хочу иметь возможность
            // drag-and-drop передвигать queue сообщений, чтобы контролировать,
            // какое сообщение следующим отправится первым". Same gesture as the
            // sidebar's groups, and deliberately the same shape: the list
            // rearranges under the pointer rather than jumping when the button
            // comes up.
            //
            // NOT while this row is being edited, for the reason `group-header`
            // records: a text field inside a draggable element cannot be
            // selected with the mouse, because the drag starts instead.
            draggable={editingId !== message.id}
            onDragStart={(event) => {
              // Firefox refuses to start a drag with no payload, and it is
              // never read back — the id is already in state below.
              event.dataTransfer.setData('text/plain', message.id);
              event.dataTransfer.effectAllowed = 'move';
              setDraggingId(message.id);
            }}
            onDragOver={(event) => {
              // A drag that did not start in this strip is not ours to accept:
              // the sidebar's chat rows are draggable too, and a chat dropped
              // on the queue would land nowhere.
              if (draggingId === null) {
                return;
              }
              // BEFORE the same-row check, and that ordering is the whole fix
              // for a REPORTED "wrong animation when i moving message in
              // message queue — it's like jumping back to its position before
              // moving". A drag whose LAST `dragover` was not prevented is an
              // unsuccessful drop, and the browser answers one by flying the
              // drag image back to where it was picked up. That is the jump.
              //
              // It fired on every reorder rather than occasionally, because
              // this list rearranges live UNDER the pointer: the carried row
              // follows the cursor, so the element the pointer is over when the
              // button comes up is almost always the dragged row itself — the
              // one case that used to return before reaching this line. The
              // move had already happened and the queue was right; only the
              // animation said otherwise, which is the worst kind of bug to
              // report, since nothing is actually broken to point at.
              //
              // The sidebar's sections have always prevented it unconditionally
              // and carry the same note. This is now the same rule in both
              // places: accept the drop everywhere the gesture can end, and
              // decide separately whether there is anything to MOVE.
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              // Passing over yourself is not a move, and reporting it would put
              // a `splice` in the caller's queue on every pointer twitch.
              if (draggingId === message.id) {
                return;
              }
              onReorder(draggingId, message.id);
            }}
            onDrop={(event) => event.preventDefault()}
            onDragEnd={() => setDraggingId(null)}
            className={cn(
              'text-[13px] text-foreground',
              // The row being carried, not the row it is over: the arrangement
              // under the cursor is already the answer, so the only thing left
              // to show is which one the pointer is holding.
              draggingId === message.id && 'opacity-40',
              // Two shapes, deliberately. A queued row is a one-line summary
              // and stays one; the EDITOR is a block, because what it holds is
              // a composer prompt — the same kind of text as the box below it,
              // and it was being asked for through a one-line slot barely
              // taller than its own border. That is the reported "some thin
              // line still left; it should be a proper text block".
              editingId === message.id && 'flex flex-col gap-2 px-2 py-2',
            )}>
            {editingId === message.id ? (
              // A Textarea, not an Input: this value is a composer prompt, and
              // `<input type=text>` applies HTML value sanitization, which
              // strips the newlines out of a multi-line one. Not
              // `ExpandableTextarea` either — its ⤢ opens a modal editor, which
              // fights this strip's own close-when-the-row-drains behaviour,
              // and it exposes no key handling to commit through.
              <>
                <span className="flex items-center gap-1.5">
                  <Clock aria-hidden="true" className="size-3 shrink-0" />
                  Editing message {position} —{' '}
                  {rowWaits
                    ? 'it waits for you to send it'
                    : dueOnceEdited && isHead
                      ? 'sends on Save or Cancel'
                      : 'it waits while you edit'}
                </span>
                <div ref={editorRef} className="flex flex-col gap-2">
                  <FieldDictationNotice view={voice} />
                  <LiveTextarea
                    ref={inputRef}
                    text={draft}
                    rows={3}
                    aria-label={`Edit queued message ${position}`}
                    // Sized like the composer it is a draft for, not like the row
                    // it replaced: real leading, real padding, three lines to
                    // start and a ceiling past which it scrolls rather than
                    // pushing the transcript off the screen. `resize-y` because
                    // the one thing a fixed block cannot know is how long THIS
                    // message is.
                    className="max-h-48 min-h-24 resize-y text-sm leading-relaxed"
                    onPointerDown={({ button }) => {
                      if (button === 0) {
                        openingSelection.current = false;
                      }
                    }}
                    onSelect={({ currentTarget: field }) => {
                      if (
                        field.selectionStart > 0 ||
                        field.selectionEnd < field.value.length
                      ) {
                        openingSelection.current = false;
                      }
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key.toLowerCase() === 'a' &&
                        (event.metaKey || event.ctrlKey)
                      ) {
                        openingSelection.current = false;
                      }
                      // One keystroke commits, so an Enter confirming an IME
                      // composition must not fire on a half-composed word.
                      if (event.nativeEvent.isComposing) {
                        return;
                      }
                      // Enter inserts a newline here — the whole point of the
                      // field — so committing moves to the modifier the composer
                      // itself uses.
                      if (
                        event.key === 'Enter' &&
                        (event.metaKey || event.ctrlKey)
                      ) {
                        event.preventDefault();
                        commit(message.id);
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setEditingId(null);
                      }
                    }}
                  />
                  {/* Committing on BLUR is gone with the one-line field, and the
                    two changes belong together: a block this size is something
                    a user clicks out of to read the transcript behind it, and
                    silently saving on the way out is only tolerable while the
                    edit is one line nobody can lose track of. With the buttons
                    visible, blur has to mean nothing at all — Cancel would
                    otherwise fire it and save the very draft it is discarding. */}
                  <DictatedActions view={voice} className="gap-1.5">
                    {(microphone) => (
                      <>
                        <span className="mr-auto">
                          ⌘↵ to save · Esc to cancel
                        </span>
                        {microphone}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground"
                          onClick={() => setEditingId(null)}>
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-sends=""
                          aria-disabled={voice?.landed || undefined}
                          onClick={() => commit(message.id)}>
                          Save
                        </Button>
                      </>
                    )}
                  </DictatedActions>
                </div>
              </>
            ) : (
              <>
                {/* The border sits on this line rather than on the row, so it
                    counts inside the 34px and a refusal below stays in-row. */}
                <div
                  data-slot="queued-controls"
                  className={cn(
                    'flex min-h-[34px] items-center gap-2 pl-2 pr-1.5',
                    index > 0 && 'border-t border-border',
                    // A phone's row cannot hold a failed message beside its
                    // words, and Retry is pressed on the whole of it.
                    failed
                      ? 'max-sm:min-h-[44px] max-sm:flex-wrap max-sm:gap-y-0 max-sm:pt-1 max-sm:pl-0'
                      : '@max-[560px]/queue:min-h-[44px] @max-[560px]/queue:pl-0',
                  )}>
                  {/* The grip REPLACES the clock rather than joining it. The
                    clock said "this is waiting", which the strip's own heading,
                    the `sends next` note and the position all already say; what
                    nothing said was that the row can be picked up. One glyph
                    per row is the budget, and this is the one that adds
                    something.

                    A real button, not a decorative handle: dragging is the only
                    way to reorder otherwise, which puts the feature out of
                    reach of the keyboard entirely. `↑`/`↓` on it move the row,
                    which is the same operation the drag performs. */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 cursor-grab text-hint active:cursor-grabbing"
                    aria-label={`Reorder queued message ${position}`}
                    title="Drag to reorder — or ↑ / ↓"
                    onKeyDown={(event) => {
                      const step =
                        event.key === 'ArrowUp'
                          ? -1
                          : event.key === 'ArrowDown'
                            ? 1
                            : 0;
                      if (step === 0) {
                        return;
                      }
                      const target = messages[index + step];
                      if (target === undefined) {
                        return;
                      }
                      // Or the composer's own scroll container moves instead of
                      // the row.
                      event.preventDefault();
                      onReorder(message.id, target.id);
                    }}>
                    <GripVertical className="size-3 shrink-0" />
                  </Button>
                  {/* A narrow row has no room for the note beside the words, so
                      there it stands under them. */}
                  <span
                    data-slot="queued-words"
                    className={cn(
                      'contents',
                      !failed &&
                        '@max-[560px]/queue:-ml-[6px] @max-[560px]/queue:flex @max-[560px]/queue:min-w-0 @max-[560px]/queue:flex-1 @max-[560px]/queue:flex-wrap @max-[560px]/queue:items-baseline @max-[560px]/queue:gap-x-2',
                    )}>
                    <span
                      className={cn(
                        'min-w-[2.5rem] flex-auto truncate',
                        !failed && '@max-[560px]/queue:flex-1',
                        failed &&
                          'max-sm:max-h-[30dvh] max-sm:basis-[calc(100%-3.5rem)] max-sm:overflow-y-auto max-sm:whitespace-pre-wrap max-sm:wrap-anywhere',
                      )}
                      title={message.text}>
                      {label}
                    </span>
                    {message.text && imageCount > 0 ? (
                      <span className="shrink-0 whitespace-nowrap">
                        +{imageCount}
                        {/* The word goes on a phone while the row says what is
                        happening to it, so its buttons stay inside. */}
                        <span className={cn(stated && 'max-sm:hidden')}>
                          {imageCount === 1 ? ' image' : ' images'}
                        </span>
                      </span>
                    ) : null}
                    {stated || !rowWaits ? (
                      <span
                        data-slot="queued-note"
                        className={cn(
                          'shrink-0 truncate text-[11.5px] leading-4 text-hint',
                          failed
                            ? 'max-sm:mr-auto max-sm:pl-10'
                            : '@max-[560px]/queue:basis-full',
                          // Never fits a phone's row; the shelf's count says it.
                          !stated && awaitsAnswer && isHead && 'max-sm:hidden',
                        )}>
                        {/* The outcome of a Send-now outranks the standing "sends
                    next": the user just acted on THIS row and is owed the
                    answer, where the position note is only ever ambient.
                    Only the HEAD goes out next — the old strip told every row
                    it was next, which on a three-deep queue was true of one. */}
                        {steer !== null ? (
                          <span
                            className="whitespace-nowrap"
                            title={
                              steer === 'held'
                                ? (heldReason ??
                                  'The run would not take it mid-turn — it goes out when this turn ends')
                                : undefined
                            }>
                            {steer === 'sending' ? 'sending…' : 'still queued'}
                          </span>
                        ) : failed ? (
                          <span className="whitespace-nowrap">
                            sending failed
                          </span>
                        ) : !rowWaits ? (
                          // The when-note is a PROMISE, and a queue that waits for the
                          // user — paused, or with no turn running whose ending would
                          // send it — does not make it. There this note is gone rather
                          // than reworded: the row carries a labelled Send instead,
                          // which says which row is next by being the one that offers
                          // the press — and a note beside a button that names the same
                          // fact is the queue strip saying it twice on one line.
                          <span
                            data-slot="queued-when"
                            title={isHead ? headNote : 'after the first'}
                            className={cn(
                              'whitespace-nowrap',
                              awaitsAnswer && isHead && 'text-attention',
                            )}>
                            {isHead ? headNote : 'after the first'}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    data-slot="queued-send-now"
                    className={cn(
                      SHELF_ACTION_CLASS,
                      'shrink-0 cursor-pointer text-[12px]',
                    )}
                    aria-label={
                      failed
                        ? `Retry queued message ${position}`
                        : `Send queued message ${position} now`
                    }
                    // `aria-disabled`, never `disabled`: the shared Button sets
                    // `disabled:pointer-events-none`, so a truly disabled control
                    // never fires the hover that would render `title` — the one
                    // place the daemon's reason is written. It would also drop
                    // out of the tab order, putting that sentence beyond a
                    // keyboard user entirely.
                    // Also inert while its own POST is in flight: the control
                    // stays hoverable (see above), and a second press would send
                    // the same message twice.
                    aria-disabled={
                      steerBlocked ||
                      steer === 'sending' ||
                      refusal !== null ||
                      nothingLeft
                    }
                    title={
                      refusal !== null
                        ? refusal
                        : nothingLeft && lostNote !== null
                          ? lostNote
                          : !turnInFlight
                            ? `${sendWord} — it starts the next turn`
                            : (steerUnavailableReason ??
                              (steerInterrupts
                                ? `${sendWord} — this stops what the agent is doing and answers this instead`
                                : `${sendWord} — into the turn already running`))
                    }
                    onClick={() => {
                      if (steerBlocked) {
                        setExplainedId(message.id);
                        return;
                      }
                      if (
                        steer === 'sending' ||
                        refusal !== null ||
                        nothingLeft
                      ) {
                        return;
                      }
                      onSteer(message.id);
                    }}>
                    {sendWord}
                  </button>
                  {/* Both withheld while the row's POST is in the air, and by
                    `aria-disabled` for the Send control's reason: the sentence
                    saying why lives in `title`, which a truly disabled button
                    never shows. */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-[24px] shrink-0 text-muted-foreground aria-disabled:text-hint"
                    aria-label={`Edit queued message ${position}`}
                    aria-disabled={posting}
                    title={
                      posting
                        ? 'Already on its way — it can no longer be changed'
                        : 'Edit before it goes out'
                    }
                    onClick={() => {
                      if (posting) {
                        return;
                      }
                      draft.set(message.text);
                      setEditingId(message.id);
                    }}>
                    <Pencil className="size-3.5 shrink-0" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-[24px] shrink-0 text-muted-foreground aria-disabled:text-hint"
                    aria-label={`Remove queued message ${position}`}
                    aria-disabled={posting}
                    title={
                      posting
                        ? 'Already on its way — it can no longer be withdrawn'
                        : 'Remove from queue'
                    }
                    onClick={() => {
                      if (posting) {
                        return;
                      }
                      onRemove(message.id);
                    }}>
                    <X className="size-3.5 shrink-0" />
                  </Button>
                </div>
                {/* Below the controls rather than among them, so a row with no
                    reason keeps its one line at every width. */}
                {(heldReason ?? blockedReason ?? waitNote) !== null ? (
                  <p
                    data-slot="queued-refusal"
                    className={cn(
                      'break-words pb-[6px] pl-[42px] pr-1.5 text-[11.5px] leading-snug @max-[560px]/queue:pl-[30px]',
                      (heldReason ?? blockedReason) === null
                        ? 'text-warning'
                        : 'text-hint',
                    )}>
                    {heldReason ?? blockedReason ?? waitNote}
                  </p>
                ) : null}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The queue's line on the composer shelf: how many wait and in which mode, as
 * a counter, and the one control that acts on the queue as a whole, Pause or
 * Resume, as an action. The rows say what each message is (`sends next`,
 * `sending…`); what a row cannot say is why it is NOT moving — `held` and
 * `waiting` are the same row — so this states the mode in words.
 */
export function QueueSummary({
  count,
  paused: pausedByUser,
  onTogglePause,
  flowingNote = 'the next goes out when this turn ends',
  waitingNote = 'nothing is running, so the next waits for you to send it',
  advancing = true,
  awaitsAnswer = false,
}: {
  count: number;
  paused: boolean;
  /** Hold the queue, or let it flow again; null where no message of it goes by itself. */
  onTogglePause: (() => void) | null;
  /** When the next message leaves an unpaused queue, after the count. */
  flowingNote?: string;
  /** Why nothing leaves an unpaused queue by itself, after the count. */
  waitingNote?: string;
  /** Whether a running turn's ending will release the head (`QueuedStrip`'s). */
  advancing?: boolean;
  /** `QueuedStrip`'s. */
  awaitsAnswer?: boolean;
}): React.JSX.Element | null {
  const compact = useShelfCompact();
  if (count === 0) {
    return null;
  }
  // Both forms spelled out rather than derived with an `s`: this app has
  // shipped `2 categorys` to the screen once already.
  const waiting = count === 1 ? '1 message' : `${count} messages`;
  const paused = pausedByUser || onTogglePause === null;
  const explanation =
    onTogglePause === null
      ? `${waiting} held until you send or remove ${count === 1 ? 'it' : 'them'}`
      : paused
        ? `Queue paused — ${waiting} held until you send them`
        : awaitsAnswer
          ? `${waiting} queued — the next goes out after you answer the card`
          : advancing
            ? `${waiting} queued — ${flowingNote}`
            : `${waiting} queued — ${waitingNote}`;
  const word = paused
    ? 'held'
    : awaitsAnswer
      ? 'waiting for your answer'
      : advancing
        ? 'queued'
        : 'waiting for you';
  // Folded, the words that say the queue waits for the user are gone: the fill says it.
  const waitingOnUser = compact && !paused && (awaitsAnswer || !advancing);
  const summaryClass = waitingOnUser
    ? shelfChip({ role: 'counter', tone: 'attention', interactive: false })
    : SHELF_STATIC_COUNTER_CLASS;
  const face = (
    <>
      <Clock aria-hidden="true" className="shrink-0 text-muted-foreground" />
      <span aria-hidden="true" className="tabular-nums">
        {count}
        <span className={SHELF_LABEL_CLASS}> {word}</span>
      </span>
      <span className="sr-only">{explanation}</span>
    </>
  );
  return (
    <>
      <ShelfFoldable
        slot="queue-summary"
        label={explanation}
        panelLabel="Queued messages"
        className={summaryClass}
        face={face}
        wide={
          <span
            data-slot="queue-summary"
            title={explanation}
            className={summaryClass}>
            {face}
          </span>
        }>
        <p className="m-0 max-w-[20rem] text-xs">{explanation}</p>
      </ShelfFoldable>
      {/* A toggle button rather than a Switch: a switch belongs to a settings
          row with a label beside it, and this states its own action in the
          word on it. `aria-pressed` makes it a toggle to a screen reader. */}
      {onTogglePause === null ? null : (
        <button
          type="button"
          data-slot="queue-pause"
          aria-pressed={paused}
          className={cn(SHELF_ACTION_CLASS, 'shrink-0 cursor-pointer')}
          title={
            paused
              ? 'Resume — the queue empties itself again as turns end'
              : 'Pause — nothing leaves the queue until you send it'
          }
          onClick={onTogglePause}>
          {paused ? (
            <Play aria-hidden="true" className="shrink-0" />
          ) : (
            <Pause aria-hidden="true" className="shrink-0" />
          )}
          <span className={SHELF_LABEL_CLASS}>
            {paused ? 'Resume' : 'Pause'}
          </span>
        </button>
      )}
    </>
  );
}
