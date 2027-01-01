---
description: The Knowledge page — reading, reviewing, editing, moving and deleting a document, and its transcript row
paths:
  - "apps/ui/src/renderer/knowledge/**"
  - "apps/ui/src/renderer/chats/knowledge-*"
---
# Knowledge page

- A document's text is drawn as Markdown, one the user never reviewed included (user decision). What waits for review is drawn raw or as a diff, never as Markdown.
- `KnowledgeReview` is the one component every place reviews in (the page, the manager chat's card).
