---
description: The Knowledge page — reading, reviewing, editing, moving and deleting a document, and its transcript row
paths:
  - "apps/ui/src/renderer/knowledge/**"
  - "apps/ui/src/renderer/chats/knowledge-*"
---
# Knowledge page

- A document's text is drawn as Markdown, one the user never reviewed included (user decision), with Show plain text in its ⋯. When the view drops something without a trace (`hidesSource`), one plain line says so. What waits for review is drawn raw or as a diff, never as Markdown, and the edit form is a plain text field with no live preview.
- A form left with typed text is held by the shell (`KnowledgeDraft`) while the page is off screen and opens again as it was. A request from another screen asks before it replaces typed text.
- Entering the page opens no document by itself but the one that stood open when the menu's section was left. What waits stands on top in a To review group and nowhere else in the list, and `KnowledgeReview` is the one component every place reviews in (the page, the manager chat's card).
- The list groups documents by place, by last read or not at all (`use-knowledge-view.ts`, kept on the device). The daemon applies every condition of the filter (`KnowledgeNarrowing`), and the list reads every page of the answer, so a band counts all it holds; what waits is read apart, every page too. A failed read keeps the last whole list, which says how old it is and offers Try again. The daemon announces no agent's read, so a row takes the last read of the document opened from it, and the list is read again when the page comes back to it.
- A `409 KNOWLEDGE_STALE` keeps the typed text and offers Reload, which asks before it drops it; a stale proposal offers its text, never Approve.
- A save quotes the document as the form was opened on it (`editing`), never what was read since. Every way out of a form with typed text asks first; while it asks, the page holds no Back entry.
- An open Approve or Reject question belongs to one revision: another one taking its place closes it, and a newer one is named as such.
- **Moving**: an open document's place (Who can read it) is edited in its form, and a changed place or handle is checked before the save (`MovePreviewField`; what the preview says: `daemon-knowledge.md` → _Moving and managing_).
  - The check stands in a box of a fixed height whose room is kept before anything is picked, so the text field never moves; on a phone it stands under the field. Who gains and who loses the document always shows there, cut with an ellipsis if need be; any other line shows whole or not at all.
  - Save sends ONE request: the move with the consent of the check on screen, and the changed text with it. Save is held, a keyboard submit too, while the check of the place and handle on screen has not answered, failed or found the handle taken (`moveSendable`). A `409 KNOWLEDGE_CHANGED` checks again and asks for a second look before saving.
  - When the move gains readers, the box also says they can read the text this save replaces (`rewritesText`).
  - A place deleted meanwhile is an error on Who can read it, never on the short name, and the check runs again once the list drops it. A deleted place shows its last name and "(deleted)", never its id; the name is cut before that mark.
- A change proposed before its document moved (`revision.movedFrom`) is shown as such on the review bar, the phone's dock and the manager chat's review; its Approve names the place it stands in now and sends it (`approvalOf`). A `409 PROPOSAL_MOVED` reads the revision again, as `PROPOSAL_STALE` does.
- Delete… asks once, names the document and how many versions go with it, offers Archive instead for an active one, and goes out as ONE request pinned at the document the dialog shows, never at what changed behind it. A failure stays in the dialog; a document that changed meanwhile is shown there as it stands now for a second press.
- An archived document offers Restore in place of Approve and of a version's restore.
- Any other action's error stands between the head and the scrolled text, never inside the scroller, where a long document hides it. What an action did is said by the in-app notice.
- A document deleted elsewhere closes with its dialog and is named, "<title> was already deleted."; an open edit form stays with its text and Save off until it is closed. The page reads nothing of a document its own press deletes.
- The transcript's knowledge row (`chats/knowledge-tool-row.tsx`) re-reads its documents when it opens, in the run's own places or the place its call named. A document the result marked (`#<id>`) is matched by that id alone and reads as gone when only another document holds its handle; an old row with no mark is matched by handle and level. A history, version or archived line is words only, never looked up or opened. A search whose result came back with no text (cursor) asks the daemon the same search again.
