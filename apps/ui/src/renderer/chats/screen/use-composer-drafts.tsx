import { type RefObject, useEffect, useId, useRef, useState } from 'react';

import { createLiveValue } from '../../components/live-value';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useWrittenRef } from '../../components/use-written-ref';
import { UPLOAD_TIMEOUT_MS } from '../../daemon-api';
import { isRemoteRuntime } from '../../remote/remote-session';
import { lostPicturesNotice } from '../composer-draft-store';
import { createComposerText } from '../composer-text';
import { browserImageCodec } from '../normalize-image';
import {
  MAX_ATTACHMENTS,
  readAsBase64,
  type StagedAttachment,
  useAttachments,
} from '../use-attachments';
import { appendPaths, useFileAttach } from '../use-file-attach';
import type { ChatsLater } from './chats-later';
import type { ChatsScreen } from './chats-screen';
import { NEW_CHAT_DRAFT, NO_BOX } from './chats-shared';
import type { ChatsShellPart } from './use-chats-shell';

const DRAFT_UNSAVED =
  'This draft could not be saved on this device — a reload would lose it.';

/** Why both composers' Send is held while a paste is still being read. */
const READING_PASTE_TITLE =
  'Reading the pasted image — it can be sent once it is ready';

/** Why both composers' Send is held while a picked file is still uploading. */
const UPLOADING_FILE_TITLE =
  'Uploading the attached file — it can be sent once it is ready';

/** The text and attachments in the composer, kept per chat. */
export function useComposerDrafts({
  screen,
  shell,
  later,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  later: RefObject<ChatsLater>;
}) {
  const { split } = screen;
  const { chatApi, sends } = shell;

  /**
   * Whether a phone shows the new-chat COMPOSER page rather than the chat
   * list. A phone has three pages — the list, the composer, an open thread —
   * and the thread is already named by `activeRunId`; this names the other
   * detail page, reached from the list's `+`.
   */
  const [mobileComposeOpen, setMobileComposeOpen] = useState(false);
  /**
   * The agents panel's own phone drawer, on the right edge.
   *
   * Component state rather than `useThreadFlag`: a panel that reopened itself
   * on every thread switch because it was left open in another one is the
   * opposite of what a drawer is for.
   */
  const { composerMemory } = sends;
  const [firstBox] = useState(() =>
    split?.id === 'side' ? NO_BOX : NEW_CHAT_DRAFT,
  );
  const [initialDraft] = useState(() => composerMemory.drafts.get(firstBox));
  const [composerText] = useState(() => createComposerText(initialDraft?.text));
  const setInput = composerText.set;
  /**
   * The unsent message each thread is holding, with its staged images.
   *
   * A draft belongs to the conversation it was written in: typing half a
   * question in one thread, looking something up in another and coming back
   * must find it still there — and must never let it be sent from the thread
   * the user happened to be standing in. Before this there was ONE composer
   * state for every thread, so switching carried the text across and the images
   * with it.
   *
   * A ref, not state: nothing renders from the map itself — the composer reads
   * the live `composerText`/`attachments`, and this is only consulted at the
   * moment of a switch. As state it would re-render every thread row on each
   * keystroke.
   *
   * Keyed by run id, with {@link NEW_CHAT_DRAFT} standing in for the landing
   * card, which is a composer the user can equally leave half-filled.
   */
  const draftsRef = useRef(composerMemory.drafts);
  /**
   * Whose draft the composer on screen is — a run id, or
   * {@link NEW_CHAT_DRAFT}. Written by `swapDraft`, the one place the composer
   * changes hands, and read by a paste still being READ when it lands.
   */
  const composerOwnerRef = useRef<string>(firstBox);
  // Images pasted into whichever composer is on screen — the landing card and
  // the follow-up card are never mounted at once, so one stage serves both.
  // Routed, because that one stage serves every thread's draft in turn and a
  // read can outlive the switch between two of them.
  const [stagedImages] = useState(() =>
    createLiveValue<StagedAttachment[]>(initialDraft?.images ?? []),
  );
  const attachments = useAttachments(
    browserImageCodec,
    {
      current: () => composerOwnerRef.current,
      elsewhere: (owner, attachment) => {
        const draft = draftsRef.current.get(owner);
        const images = draft?.images ?? [];
        // The cap the live stage enforces, applied where nothing can say so: the
        // draft is off screen, so the surplus image is dropped rather than
        // parked where the daemon would refuse the whole message over it.
        if (images.length >= MAX_ATTACHMENTS) {
          return;
        }
        draftsRef.current.set(owner, {
          text: draft?.text ?? '',
          images: [...images, attachment],
        });
      },
    },
    stagedImages,
  );
  const attachmentsRef = useRef<StagedAttachment[]>([]);
  useWrittenRef(attachmentsRef, attachments.attachments);
  /** The box on screen is stored as it is written, so a reload brings it back. */
  const storeDraft = useLatestCallback((): void => {
    const owner = composerOwnerRef.current;
    if (owner === NO_BOX) {
      return;
    }
    draftsRef.current.set(owner, {
      text: composerText.get(),
      images: attachmentsRef.current,
    });
    if (composerMemory.unsaved(owner)) {
      later.current.setError(DRAFT_UNSAVED);
    }
  }, [composerText, composerMemory]);
  useEffect(
    () => composerText.subscribe(storeDraft),
    [composerText, storeDraft],
  );
  useEffect(() => {
    storeDraft();
  }, [attachments.attachments, storeDraft]);
  useEffect(() => {
    if (initialDraft?.lostImages) {
      attachments.restore(
        initialDraft.images,
        lostPicturesNotice(initialDraft.lostImages),
      );
    }
  }, []);
  // The paperclip. Images join the stage above; anything else becomes a path
  // in the text — its own on the Mac, an uploaded copy's on a phone — written
  // into whichever draft it was picked for. See `useFileAttach`.
  const uploadFile = useLatestCallback(
    async (file: File): Promise<string> =>
      (
        await chatApi.uploadChatFile(
          {
            uploadChatFileDto: {
              name: file.name,
              data: await readAsBase64(file),
            },
          },
          { signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
        )
      ).path,
    [],
  );
  /** The same for a file of this Mac that a draft kept by its path; for one send it is copied once. */
  const copyFile = useLatestCallback(
    async (path: string, sendId: string): Promise<string> =>
      (
        await chatApi.copyChatFile(
          { copyChatFileDto: { path, once: sendId } },
          { signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
        )
      ).path,
    [],
  );
  /** The box holds the text with their paths by now. */
  const keepAttached = useLatestCallback(
    (owner: string, paths: readonly string[]): void => {
      const draft = draftsRef.current.get(owner);
      if (draft !== undefined) {
        draftsRef.current.set(owner, {
          ...draft,
          files: [...(draft.files ?? []), ...paths],
        });
      }
    },
    [],
  );
  /** The visible composer's folder is on another machine, where a path of this one names nothing. */
  const foldersAwayRef = useRef(false);
  const fileAttach = useFileAttach({
    remote: () => isRemoteRuntime() || foldersAwayRef.current,
    stageImages: attachments.addFiles,
    resolvePath: (file) => window.geniro.filePath(file),
    upload: uploadFile,
    currentOwner: () => composerOwnerRef.current,
    deliver: (owner, paths) => {
      if (owner === composerOwnerRef.current) {
        setInput((text) => appendPaths(text, paths));
        return;
      }
      const draft = draftsRef.current.get(owner);
      draftsRef.current.set(owner, {
        text: appendPaths(draft?.text ?? '', paths),
        images: draft?.images ?? [],
      });
    },
    keep: keepAttached,
  });
  const dictationScope = useId();
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /** Dictated words for a thread that is not on screen go into its draft; a deleted thread has none. */
  const rewriteDraft = useLatestCallback(
    (owner: string, change: (text: string) => string): boolean => {
      if (!mountedRef.current) {
        return false;
      }
      if (owner === composerOwnerRef.current) {
        setInput(change(composerText.get()));
        return true;
      }
      if (
        owner !== NEW_CHAT_DRAFT &&
        !later.current.runsRef.current.some((run) => run.id === owner)
      ) {
        return false;
      }
      const draft = draftsRef.current.get(owner);
      draftsRef.current.set(owner, {
        text: change(draft?.text ?? ''),
        images: draft?.images ?? [],
      });
      return true;
    },
    [],
  );
  /**
   * What the composer holds is not yet what the user gave it — a paste still
   * being read, or a picked file still uploading. Both sends refuse while it
   * lasts, and the button says which.
   */
  const attachBusy = attachments.reading || fileAttach.uploading;
  const attachBusyTitle = attachments.reading
    ? READING_PASTE_TITLE
    : UPLOADING_FILE_TITLE;

  return {
    composerMemory,
    attachmentsRef,
    setInput,
    attachments,
    composerText,
    draftsRef,
    composerOwnerRef,
    mountedRef,
    setMobileComposeOpen,
    mobileComposeOpen,
    attachBusy,
    uploadFile,
    copyFile,
    keepAttached,
    keepPasted: (paths: readonly string[]): void =>
      keepAttached(composerOwnerRef.current, paths),
    fileAttach,
    foldersAwayRef,
    dictationScope,
    rewriteDraft,
    attachBusyTitle,
  };
}

export type ComposerDraftsPart = ReturnType<typeof useComposerDrafts>;
