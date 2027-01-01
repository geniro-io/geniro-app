import { Paperclip } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { focusRaisesKeyboard } from '../components/hardware-keyboard';
import { LiveTextarea } from '../components/live-text-fields';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../components/ui/utils';
import {
  type ComposerDictation,
  useComposerDictation,
} from '../dictation/composer-dictation';
import {
  DictationAlert,
  DictationAnnouncer,
  DictationAtEndNote,
  DictationButton,
  DictationInsertButton,
  DictationRow,
} from '../dictation/dictation-controls';
import { useFoldersOnMachine } from '../folder-host';
import { AttachFilesButton } from './attach-files-button';
import { AttachmentStrip } from './attachment-strip';
import { COMPOSER_TEXTAREA_GROWTH } from './composer-card';
import {
  type ComposerText,
  createComposerText,
  useComposerTextFact,
} from './composer-text';
import { insertPastedFilePaths, pastedFilesOf } from './paste-file-paths';
import { SendHeldContext } from './send-button';
import {
  type SuggestedReply,
  SuggestedReplyLayer,
  takeSuggestionKey,
} from './suggested-reply';
import type { StagedAttachment } from './use-attachments';
import { GIVES_ROOM_CLASS } from './use-room-over-keyboard';

type TextareaProps = Omit<ComponentProps<typeof Textarea>, 'onPaste'>;

/** The same message input, attachments and control row on every chat surface. */
/**
 * The composer's four shapes: the new-chat box and a thread's box share one
 * look, the phone's new-chat page docks one round line at the bottom, + and
 * Send on either side of its field, and a phone's thread and a small window
 * keep one line until something is typed (on a phone, or attached), when the
 * field takes the card's width and its controls a row under it.
 */
export type ComposerLook = 'start' | 'thread' | 'dock' | 'line';

export const CARD_CLASS: Record<ComposerLook, string> = {
  start:
    'rounded-[14px] bg-card pt-[14px] pr-[10px] pb-[10px] pl-[16px] shadow-[0_0_0_1px_var(--border)]',
  thread:
    'rounded-[14px] bg-card pt-[14px] pr-[10px] pb-[10px] pl-[16px] shadow-[0_0_0_1px_var(--border)]',
  dock: 'flex flex-wrap items-end rounded-[24px] bg-card p-[6px] shadow-[0_0_0_1px_var(--border)] [&_[data-slot=composer-add]]:size-[36px]',
  line: 'flex flex-wrap items-center gap-[4px] rounded-[12px] bg-card py-[6px] pr-[8px] pl-[6px] shadow-[0_0_0_1px_var(--border)] max-sm:min-h-[48px] max-sm:gap-x-[8px] max-sm:gap-y-[6px] max-sm:rounded-[20px] max-sm:py-[8px] max-sm:pr-[10px] max-sm:pl-[10px]',
};

/**
 * The queued messages' place inside a composer card, above its field: a
 * one-line card wraps them onto a row of their own, a taller card gives them
 * its top, each above a hairline.
 */
export const COMPOSER_QUEUE_CLASS = {
  line: 'order-first -mt-[2px] mb-[2px] min-w-0 basis-full border-b border-border pb-[4px]',
  card: '-mt-[8px] mb-[10px] -ml-[8px] border-b border-border pb-[6px]',
} as const;

/** A composer card's ring while its field holds the focus. */
export const CARD_FOCUS_CLASS =
  'transition-shadow duration-fast ease-standard has-[textarea:focus]:shadow-[0_0_0_1px_var(--ring)]';

/** A composer field drawn bare inside its card, which carries the look. */
export const FIELD_RESET_CLASS =
  'rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:border-0 focus-visible:ring-0';

export const FIELD_CLASS: Record<ComposerLook, string> = {
  start: 'min-h-[52px] text-[14px]/[21px]',
  thread: 'min-h-[44px] text-[14px]/[21px]',
  dock: 'min-h-[36px] min-w-0 flex-1 px-[8px] py-[6px] text-[16px]/[24px]',
  line: 'min-h-[24px] min-w-0 flex-1 text-[14px]/[21px] not-placeholder-shown:order-first not-placeholder-shown:basis-full not-placeholder-shown:px-[6px] max-sm:text-[16px]/[24px]',
};

/** A phone's one-line card with something attached: the field stands on its own row, as for typed text. */
const LINE_FIELD_OWN_ROW_CLASS =
  'max-sm:order-first max-sm:basis-full max-sm:px-[6px]';

/** While a one-line card is dictated into, its empty field gives the row its place and keeps the focus. */
const LINE_FIELD_YIELDS_CLASS =
  'sm:placeholder-shown:order-first sm:placeholder-shown:-mr-[5px] sm:placeholder-shown:h-[24px] sm:placeholder-shown:w-px sm:placeholder-shown:flex-none sm:placeholder-shown:overflow-hidden sm:placeholder-shown:opacity-0';

/** The field's box while grey text lies over it: it takes the field's place in the card, whose size stays the field's own. */
const SUGGESTED_FIELD_CLASS: Record<ComposerLook, string> = {
  start: 'relative',
  thread: 'relative',
  dock: 'relative min-w-0 flex-1',
  line: 'relative min-w-0 flex-1',
};

/** While a docked card is dictated into, its field stands over the recording's row. */
const DOCK_FIELD_ABOVE_CLASS = 'order-first basis-full';

const NO_TEXT = createComposerText('');

const isFileDrag = (event: React.DragEvent): boolean =>
  [...event.dataTransfer.types].includes('Files');

export function MessageComposer({
  attachments,
  onRemoveAttachment,
  onAttachFiles,
  onPathsPasted,
  add,
  onPasteImages,
  text,
  textareaProps,
  actions,
  stop,
  dictation: dictated,
  queued,
  look = 'thread',
  suggestion = null,
  children,
}: {
  attachments: StagedAttachment[];
  onRemoveAttachment: (key: string) => void;
  onAttachFiles: (files: File[]) => void;
  /** Files whose paths a paste has just written into the field. */
  onPathsPasted?: (paths: readonly string[]) => void;
  /** Stands in the paperclip's place: a "+" that also picks files. */
  add?: ReactNode;
  onPasteImages: (data: DataTransfer | null) => boolean;
  text?: ComposerText;
  textareaProps: TextareaProps;
  actions: ReactNode;
  /** The agent's Stop, which stays while the rest of the row gives way to a recording. */
  stop?: ReactNode;
  /** Where dictated words go; left out, the field has no microphone. */
  dictation?: ComposerDictation;
  /** The messages queued for this thread, drawn inside the card above the field. */
  queued?: ReactNode;
  look?: ComposerLook;
  /** The user's likely next message, for an empty field: its owner passes null once the field holds anything. */
  suggestion?: SuggestedReply | null;
  children: ReactNode;
}): React.JSX.Element {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const storeEmpty = useComposerTextFact(text ?? NO_TEXT, (now) => now === '');
  const empty = text === undefined ? textareaProps.value === '' : storeEmpty;
  const staged = look === 'line' && attachments.length > 0;
  const voice = useComposerDictation(dictated, root, empty);
  const phase = voice?.phase ?? null;
  const suggestionId = useId();
  const onShown = suggestion?.onShown ?? null;
  useEffect(() => onShown?.(), [onShown]);
  const takeSuggestion = (): void => {
    suggestion?.take();
    const input = root.current?.querySelector<HTMLTextAreaElement>(
      'textarea[data-slot="composer-field"]',
    );
    if (input && !focusRaisesKeyboard(input)) {
      input.focus();
    }
  };
  const fieldProps: TextareaProps = {
    ...textareaProps,
    ...(suggestion === null
      ? {}
      : {
          'aria-describedby': [textareaProps['aria-describedby'], suggestionId]
            .filter(Boolean)
            .join(' '),
          onKeyDown: (event) => {
            if (!takeSuggestionKey(event, suggestion)) {
              textareaProps.onKeyDown?.(event);
            }
          },
        }),
    className: cn(
      COMPOSER_TEXTAREA_GROWTH,
      FIELD_RESET_CLASS,
      FIELD_CLASS[look],
      // Brought into sight over a phone's keyboard, its buttons come with it.
      'max-sm:scroll-mb-[80px]',
      staged && LINE_FIELD_OWN_ROW_CLASS,
      look === 'line' && phase !== null && LINE_FIELD_YIELDS_CLASS,
      look === 'dock' && phase !== null && DOCK_FIELD_ABOVE_CLASS,
      suggestion !== null && 'placeholder:text-transparent',
      textareaProps.className,
    ),
  };
  const onMachine = useFoldersOnMachine();
  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const staged = onPasteImages(event.clipboardData);
    // A path of this computer names nothing there, so the files go along.
    const carried = onMachine ? pastedFilesOf(event.clipboardData) : [];
    if (carried.length > 0) {
      onAttachFiles(carried);
    }
    const pasted = onMachine ? [] : insertPastedFilePaths(event.clipboardData);
    if (pasted.length > 0) {
      onPathsPasted?.(pasted);
    }
    if (staged || carried.length > 0 || pasted.length > 0) {
      event.preventDefault();
    }
  };
  const droppable = textareaProps.disabled !== true;
  const oneRow = look === 'line' || look === 'dock';
  const input =
    text === undefined ? (
      <Textarea {...fieldProps} data-slot="composer-field" onPaste={onPaste} />
    ) : (
      <LiveTextarea
        {...fieldProps}
        data-slot="composer-field"
        text={text}
        onPaste={onPaste}
      />
    );
  // Always the same wrapper, or the field would be mounted anew and lose the focus.
  const field = (
    <div
      data-slot="composer-field-box"
      className={
        suggestion === null ? 'contents' : SUGGESTED_FIELD_CLASS[look]
      }>
      {input}
      {suggestion === null ? null : (
        <SuggestedReplyLayer
          text={suggestion.text}
          describedById={suggestionId}
          oneLine={oneRow}
          onUse={takeSuggestion}
        />
      )}
    </div>
  );
  const attach = add ?? (
    <AttachFilesButton
      onFiles={onAttachFiles}
      disabled={textareaProps.disabled}
    />
  );
  const presses = (
    <>
      {voice === null ? null : <DictationAnnouncer view={voice} />}
      {phase === null ? (
        <>
          {voice === null ? null : (
            <DictationButton
              view={voice}
              disabled={textareaProps.disabled === true}
            />
          )}
          <SendHeldContext value={voice?.landed === true}>
            <span data-slot="composer-actions" className="contents">
              {actions}
            </span>
          </SendHeldContext>
        </>
      ) : (
        <DictationInsertButton
          phase={phase}
          className={cn(look === 'dock' && 'size-[36px] rounded-[18px]')}
        />
      )}
      {stop}
    </>
  );
  return (
    <div
      ref={root}
      data-slot="composer-drop"
      onDragEnter={(event) => {
        if (droppable && isFileDrag(event)) {
          depth.current += 1;
          setDragging(true);
        }
      }}
      onDragOver={(event) => {
        if (droppable && isFileDrag(event)) {
          event.preventDefault();
        }
      }}
      onDragLeave={(event) => {
        if (droppable && isFileDrag(event)) {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) {
            setDragging(false);
          }
        }
      }}
      onDrop={(event) => {
        if (!droppable || !isFileDrag(event)) {
          return;
        }
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        const dropped = [...event.dataTransfer.files];
        if (dropped.length > 0) {
          onAttachFiles(dropped);
        }
      }}>
      {dragging ? (
        <div
          data-slot="composer-drop-zone"
          className="grid min-h-[92px] place-items-center rounded-[14px] border-[1.5px] border-dashed border-hint bg-card text-[13px] text-muted-foreground">
          <span className="flex items-center gap-[8px]">
            <Paperclip aria-hidden="true" className="size-[14px]" />
            Drop files to attach
          </span>
        </div>
      ) : null}
      {voice === null || voice.notice === null ? null : (
        <div data-slot="composer-dictation-alert" className="pb-[8px]">
          <DictationAlert view={voice} />
        </div>
      )}
      <div
        data-slot="composer-card"
        data-look={look}
        data-empty={(empty && !staged) || undefined}
        className={cn(
          CARD_FOCUS_CLASS,
          CARD_CLASS[look],
          dragging && 'hidden',
        )}>
        {oneRow ? (
          <>
            {queued === undefined ? null : (
              <div
                data-slot="composer-queue"
                data-gives-room=""
                className={cn(COMPOSER_QUEUE_CLASS.line, GIVES_ROOM_CLASS)}>
                {queued}
              </div>
            )}
            <AttachmentStrip
              attachments={attachments}
              onRemove={onRemoveAttachment}
              className={cn(
                'order-first basis-full pb-[4px]',
                look === 'dock'
                  ? 'px-[8px] pt-[8px]'
                  : 'px-[6px] pt-[6px] max-sm:pt-[8px]',
              )}
            />
            <span className={cn('contents', phase !== null && 'hidden')}>
              {attach}
            </span>
            {field}
            {voice?.textAtEnd ? (
              <DictationAtEndNote className="basis-full px-[6px]" />
            ) : null}
            {phase === null ? null : (
              <DictationRow phase={phase} sends={voice?.sends} />
            )}
            <div
              className={cn(
                look === 'dock'
                  ? 'contents'
                  : 'flex min-w-0 shrink-0 items-center gap-[2px]',
                look === 'line' &&
                  (!empty || staged) &&
                  'max-sm:shrink max-sm:grow max-sm:basis-0 max-sm:justify-end max-sm:[&>*]:min-w-0',
                phase !== null && 'hidden',
              )}>
              {children}
            </div>
            <span
              className={cn(
                'ml-auto flex shrink-0 items-center gap-[12px]',
                voice !== null && 'min-h-[30px]',
              )}>
              {presses}
            </span>
          </>
        ) : (
          <>
            {queued === undefined ? null : (
              <div
                data-slot="composer-queue"
                data-gives-room=""
                className={cn(COMPOSER_QUEUE_CLASS.card, GIVES_ROOM_CLASS)}>
                {queued}
              </div>
            )}
            <AttachmentStrip
              attachments={attachments}
              onRemove={onRemoveAttachment}
              className="px-0 pt-[2px] pb-[12px]"
            />
            {field}
            {voice?.textAtEnd ? (
              <DictationAtEndNote className="mt-[4px]" />
            ) : null}
            <div className="mt-[4px] flex items-center gap-[2px] max-sm:mt-[5px]">
              {phase === null ? null : (
                <DictationRow
                  phase={phase}
                  sends={voice?.sends}
                  className="-ml-[8px]"
                />
              )}
              <div
                className={cn(
                  '-ml-[8px] flex min-w-0 flex-1 items-center gap-[2px] [&>*]:min-w-0',
                  phase !== null && 'hidden',
                )}>
                {attach}
                {look === 'thread' ? (
                  <span className="ml-auto flex min-w-0 items-center gap-[2px] [&>*]:min-w-0">
                    {children}
                  </span>
                ) : (
                  children
                )}
              </div>
              <span
                className={cn(
                  'flex shrink-0 items-center gap-[12px]',
                  voice !== null && 'min-h-[30px]',
                )}>
                {presses}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
