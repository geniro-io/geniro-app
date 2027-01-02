import {
  HOST_KNOWLEDGE_READ_TOOL,
  HOST_KNOWLEDGE_SAVE_TOOL,
  HOST_KNOWLEDGE_SEARCH_TOOL,
} from '../../../agents/chat.types';
import { resourceCardWait } from '../resource-card-tool';

/** What a model reads about `knowledge_manage`. */
export function knowledgeManageInstructions(answersAtOnce: boolean): string {
  return (
    "Move, rename, archive, restore or delete a knowledge document, put it into or out of every chat's index, or bring back one of its earlier versions. Use it when the user asks for one of those steps. " +
    'A move takes the SAME document to Global, any team or any project — id, handle, text, revision and history stay, so references by its handle keep working wherever its new readers are — so never copy a document to another place and remove the old one. ' +
    `Find each document first with ${HOST_KNOWLEDGE_SEARCH_TOOL} (status "archived" for an archived one, then pass archived: true for it) or ${HOST_KNOWLEDGE_READ_TOOL}, and pass the rev you read. ` +
    'Several documents taking the same step are one call and one card. ' +
    'The user decides from the card alone, often on a phone and without the chat, so reason says why in one or two plain sentences; for archive and delete, replaced_by says what agents use instead and lost what goes with the document. Read the document before you say what is lost. ' +
    'Geniro adds the rest itself: the title, the place, when it was last read, who gains and who loses it, and the instructions and documents this chat can see that name it; it may say the check was incomplete. Read the result and tell the user. ' +
    'Delete is for good and frees the handle: say so, and offer archive when the user may want it back; an active document is archived and deleted in the one press. ' +
    `restore_version brings back the text of one applied version of one active document (version: the rev ${HOST_KNOWLEDGE_READ_TOOL} with history lists) as its newest revision; the current text stays in its history. An archived document's text is closed to agents: restore it first. ` +
    resourceCardWait(answersAtOnce, 'the card’s button') +
    'When it is refused: HANDLE_TAKEN — that place cannot take the handle and nothing was overwritten: ask the user which handle to use there, then call again with it; KNOWLEDGE_STALE — read the document again and act on what it says now; NOT_FOUND — search again; NOTHING_TO_DO — it already stands as asked. A card answered Not saved (KNOWLEDGE_CHANGED or stale) changed after it was shown, and nothing was written: read the document again before another card. ' +
    `Do NOT use it to change a document's text, title or when-to-read — ${HOST_KNOWLEDGE_SAVE_TOOL} does that — nor for a step the user did not ask for.`
  );
}
