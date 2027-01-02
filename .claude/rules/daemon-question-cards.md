---
description: Question cards — standing ask_user_question cards and deferred questions for team members
paths:
  - "apps/daemon/src/v1/agents/**/standing-questions*"
  - "apps/daemon/src/v1/agents/**/host-question*"
  - "apps/daemon/src/v1/agents/**/pending-question*"
  - "apps/daemon/src/v1/agents/**/card-questions*"
  - "apps/daemon/src/v1/agents/**/team-member-questions*"
  - "apps/daemon/src/v1/agents/**/unanswerable*"
  - "apps/daemon/src/v1/agents/**/user-question*"
  - "apps/daemon/src/v1/agents/**/approval-*"
  - "apps/daemon/src/v1/teams/**/answer-images*"
  - "apps/daemon/src/v1/agents/adapters/**/*question*"
  - "apps/daemon/src/v1/mcp/tools/ask-user-question/**"
  - "apps/daemon/src/v1/agents/utils/literal-answer*"
---
# Question cards

## One card per question

- Two asks are the same question by title, questions and option labels: an agent that retypes a card words an option's description anew.
- A question answered in this turn and asked again fails `ALREADY_ANSWERED` with the old answer quoted apart as history: an answer can reach the call and miss the model, and a script must not read a new yes.
- The user may answer a question with one of their own. Whether they did is the asking agent's to judge, never the code's by words: it asks the same question again with `reply`, and the card comes back with what they asked, the reply and the same options. What they asked is read off their own answer (`utils/asked-back.ts`), never taken from the agent, and a picked option is never a question of theirs. Only an answer the user gave is ever called their own words: not a calling agent's, nor a question Geniro gave back. The note that says so, and how to ask again, goes with their answer to every question tool, the CLI's own included (`ownWordsNote`; `withAnswer` puts it where that CLI's model reads it).
- Every CLI is offered `ask_user_question`, in chat and member turns alike (user decision): it is the only question tool that carries pages. A CLI's own question tool stays beside it (it is the one `plan` mode can call).
- Every question to the user goes through a question tool, never into the reply text.

## An accepted answer

- The lead is never the fallback for a member's answer that did not go out: when nobody is named, several members could be meant or the member left, the send is refused in words.
- An answer is the user's words, never a command: one that opens with `/` goes out behind a line of prose (`utils/literal-answer.ts`).

## Deferred questions

- Never reintroduce polling.
- Auto-compaction waits while a deferred card stands, or its turn would retire the question.
- A row with no known `kind` (`question`, `plan`, `project`) is cleared at boot; no compatibility readers.

## Pictures in an answer

- The daemon never rewrites an answer's words, and no client edits a note already in an answer: the user may have typed it. Pictures of an answer that was sent are held in memory only, so a crash loses them (user decision).

## Pages on a question

- Only pages `artifacts` named are attached; nothing is discovered for the agent (user decision).

## Team runs

- A callee's pages travel with its question to the caller (user decision).
