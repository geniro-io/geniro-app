import { useLayoutEffect, useRef } from 'react';

import { dialogFootClass } from './dialog-foot';
import { ErrorText } from './error-text';
import { Button } from './ui/button';
import { Dialog, swallowFollowingTap } from './ui/dialog';
import { swallowHeldKey } from './ui/held-key';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/** A button's name, as wide as the other name it takes. */
function SteadyLabel({
  label,
  other,
}: {
  label: string;
  other: string | undefined;
}): React.ReactNode {
  return other === undefined ? (
    label
  ) : (
    <span
      data-other={other}
      className="inline-grid justify-items-center after:invisible after:h-0 after:overflow-hidden after:content-[attr(data-other)]">
      {label}
    </span>
  );
}

/** A confirm's opening words. A refusal scrolls inside their box: no length of it moves what stands below. */
export function ConfirmLead({
  error,
  children,
}: {
  error: string | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The press that was refused may have scrolled these words out of a tall dialog on a phone.
    if (error !== null) {
      box.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [error]);
  return (
    <div ref={box} className="relative scroll-mt-[12px]">
      <p className={error === null ? undefined : 'invisible'}>{children}</p>
      {error === null ? null : (
        <ErrorText className="scroll-y-visible absolute inset-0 overflow-y-auto">
          {error}
        </ErrorText>
      )}
    </div>
  );
}

/**
 * What a confirm asks about beside the action itself. Locked while the action is
 * in flight, so the answers on screen are the ones that were sent; a refusal
 * opens them again. A choice reached by Tab stops above pinned actions.
 */
export function ConfirmChoices({
  busy,
  children,
}: {
  busy: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <fieldset
      data-slot="confirm-choices"
      disabled={busy}
      className="contents [&_button]:scroll-mb-[72px]">
      {children}
    </fieldset>
  );
}

/**
 * The one modal confirmation for a destructive action — a title, what is about
 * to happen, and Cancel / <destructive action>. Built on the shared `Dialog`
 * (Escape, backdrop click, focus trap), so a confirm reads and behaves the
 * same everywhere.
 *
 * The caller owns `open` and closes on success; a failed action keeps the
 * dialog up carrying `error`, mirroring `TeamMetaDialog`'s contract.
 * While `busy`, Cancel/Escape/backdrop are inert — a half-finished delete
 * must not have its dialog yanked out from under it.
 *
 * The question is its title, its `confirmLabel`, its text and `asks`. One that
 * changes while the dialog is open asks anew, so the press that answered the
 * first never answers it: focus leaves the confirm button for Cancel, and a key
 * still held down or the second tap of a double tap is swallowed.
 */
export function ConfirmDialog({
  open,
  busy = false,
  error,
  errorInPlace = false,
  title,
  confirmLabel,
  asks,
  confirmVariant = 'destructive',
  busyLabel,
  confirmDisabled = false,
  cancelLabel = 'Cancel',
  otherLabels,
  note,
  actions = true,
  pinActions = false,
  phoneSheet = false,
  alternative,
  className,
  onCancel,
  onConfirm,
  children,
}: {
  open: boolean;
  /** The action is in flight — both buttons lock. */
  busy?: boolean;
  error?: string | null;
  /**
   * The error stands in the description's place and takes exactly its room, a
   * longer one scrolling there, so the buttons never move. For an expected
   * refusal under a description of several lines.
   */
  errorInPlace?: boolean;
  title: string;
  /** Label of the destructive button (e.g. "Delete"). */
  confirmLabel: string;
  /**
   * What confirming acts on, where the title, the label and a plain-text body
   * can stay the same while it changes: the revision a refusal brought, a list
   * read again.
   */
  asks?: string;
  /**
   * `default` for a confirm that destroys NOTHING — archiving a settled chat
   * asks because the row leaves the list, not because anything is lost, and a
   * red button there says the opposite of the sentence above it.
   */
  confirmVariant?: 'destructive' | 'default';
  /** The confirm button's name while busy (e.g. "Deleting…"), its spinner standing over the label. */
  busyLabel: string;
  /** Disables the confirm button alone; Cancel stays usable. */
  confirmDisabled?: boolean;
  /** The safe way out's label, as Close once nothing is left to cancel. */
  cancelLabel?: string;
  /**
   * The names these buttons take in the dialog's other state: each keeps the
   * width of its longer one, so no button moves when the names change.
   */
  otherLabels?: { confirm: string; cancel: string };
  /** A short line at the footer's left, beside the buttons (Can't be undone). */
  note?: React.ReactNode;
  /** False once the action is over and the dialog only shows its outcome. */
  actions?: boolean;
  /**
   * The buttons, and the error over them, stay at the dialog's bottom edge
   * while its text scrolls behind them, for a question that can be taller than a phone's window.
   */
  pinActions?: boolean;
  /** On a phone the question is a sheet from the bottom edge, its two buttons filled and equally wide. */
  phoneSheet?: boolean;
  alternative?: {
    label: string;
    busyLabel: string;
    busy: boolean;
    onPress: () => void;
  };
  /** The card's width, for a confirm that lists more than a sentence. */
  className?: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** What is about to happen, and anything the user can't undo. */
  children: React.ReactNode;
}): React.JSX.Element {
  const sheet = useNarrowViewport() && phoneSheet;
  const working = busy || alternative?.busy === true;
  const errorPinned = pinActions && !errorInPlace;
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const question = JSON.stringify([
    title,
    confirmLabel,
    typeof children === 'string' ? children : null,
    asks,
  ]);
  const asked = useRef<string | null>(null);
  const answered = useRef(false);
  /** The question changed under a press; the rest of that multi-click is no answer. */
  const changedUnderPress = useRef(false);
  useLayoutEffect(() => {
    if (!open) {
      asked.current = null;
      answered.current = false;
      changedUnderPress.current = false;
      return;
    }
    // Cancel takes no focus while the action is in flight.
    if (working) {
      return;
    }
    const before = asked.current;
    asked.current = question;
    const wasAnswered = answered.current;
    answered.current = false;
    const button = confirmButton.current;
    if (before === null || before === question || button === null) {
      return;
    }
    const guards: (() => void)[] = [];
    if (wasAnswered) {
      changedUnderPress.current = true;
      guards.push(swallowFollowingTap(button.getBoundingClientRect()));
    }
    if (document.activeElement === button) {
      cancelButton.current?.focus();
      guards.push(swallowHeldKey());
    }
    return () => guards.forEach((stop) => stop());
  }, [open, working, question]);
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      closeHeld={working}
      phoneSheet={phoneSheet}
      initialFocus={alternative === undefined ? undefined : cancelButton}
      title={<span className="wrap-anywhere">{title}</span>}
      className={className}>
      <div className="flex flex-col">
        <div className="relative">
          <div
            className={
              'leading-[1.5] text-muted-foreground ' +
              (sheet ? 'text-[15px]' : 'text-[13px]') +
              (error && errorInPlace ? ' invisible' : '')
            }>
            {children}
          </div>
          {error && !errorPinned ? (
            <ErrorText
              className={
                errorInPlace
                  ? 'scroll-x-visible absolute inset-0 overflow-y-auto [&::-webkit-scrollbar]:w-[8px]'
                  : 'mt-[8px]'
              }>
              {error}
            </ErrorText>
          ) : null}
        </div>
        <div
          data-slot="confirm-dialog-footer"
          className={cn(
            dialogFootClass({ pinned: pinActions, sheet }),
            (pinActions || (sheet && alternative !== undefined)) && 'flex-wrap',
          )}>
          {error && errorPinned ? (
            <ErrorText className="basis-full px-[2px] pb-[4px]">
              {error}
            </ErrorText>
          ) : null}
          {note ? (
            <span
              data-slot="confirm-dialog-note"
              className="mr-auto flex min-w-0 items-center gap-[6px] text-[12px] text-muted-foreground">
              {note}
            </span>
          ) : null}
          {actions ? (
            <>
              {alternative === undefined ? null : (
                <Button
                  type="button"
                  variant="secondary"
                  size={sheet ? 'touch' : undefined}
                  className={
                    sheet ? 'order-last basis-full' : 'mr-auto max-sm:h-touch'
                  }
                  busy={alternative.busy}
                  aria-label={
                    alternative.busy ? alternative.busyLabel : undefined
                  }
                  disabled={busy}
                  onClick={alternative.onPress}>
                  {alternative.label}
                </Button>
              )}
              <Button
                ref={cancelButton}
                type="button"
                variant={sheet ? 'secondary' : 'ghost'}
                size={sheet ? 'touch' : undefined}
                className={sheet ? 'min-w-0 flex-1' : 'max-sm:h-touch'}
                disabled={working}
                onClick={onCancel}>
                <SteadyLabel label={cancelLabel} other={otherLabels?.cancel} />
              </Button>
              <Button
                ref={confirmButton}
                type="button"
                variant={
                  sheet && confirmVariant === 'destructive'
                    ? 'solid-destructive'
                    : confirmVariant
                }
                size={sheet ? 'touch' : undefined}
                className={cn(
                  sheet ? 'min-w-0 flex-1' : 'max-sm:h-touch',
                  // A danger button is narrower inside than a plain one.
                  otherLabels !== undefined && 'px-[8px]',
                )}
                busy={busy}
                aria-label={busy ? busyLabel : undefined}
                disabled={confirmDisabled || alternative?.busy === true}
                onClick={(event) => {
                  if (changedUnderPress.current && event.detail > 1) {
                    return;
                  }
                  changedUnderPress.current = false;
                  answered.current = true;
                  onConfirm();
                }}>
                <SteadyLabel
                  label={confirmLabel}
                  other={otherLabels?.confirm}
                />
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
