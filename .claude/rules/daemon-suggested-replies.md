---
description: Suggested replies — who writes them, when a model is asked, what is counted
paths:
  - "apps/daemon/src/v1/suggested-replies/**"
  - "apps/daemon/src/v1/agents/**/thread-excerpt*"
  - "apps/ui/src/main/suggested-replies-config-push*"
  - "apps/ui/src/renderer/chats/suggested-reply*"
  - "apps/ui/src/renderer/chats/use-suggested-reply*"
  - "apps/ui/src/renderer/settings/suggested-replies*"
---
# Suggested replies

`v1/suggested-replies`: the user's likely next message, asked for by a client that shows the thread. The daemon never asks by itself, so a thread nobody looks at spends nothing.

## Who writes

- Only the model the settings name writes a reply (user decision: no model is ever picked for the user). A writer set to the thread's own or a light model asks nobody when the account of the member that spoke last is not certain: the text must not reach an account the thread did not run on.
- A spent allowance raises no count in Settings: the row names the account and the reset, and General carries a triangle (user decision). `GET status` of the suggested replies starts no CLI.

## When a model is asked

- An answer is shown from `SUGGESTED_REPLY_MIN_CHANCE` on (user decision, due for the user's review of the figures on 10 January 2027).
- What a good suggestion says is the prompt's to ask for, never a list of words in the code (user decision).
- An answer on a card relayed from another chat is the user's word: no suggestion until this chat's agent writes again. The excerpt says only that it happened, never the question or the answer, which could reach an account that thread never used. One the user answered with a question counts only until the question comes back.

## What is kept

- No text of a suggestion or of a thread is written anywhere, the log included.

## On screen

- The text is a layer over the field, never its placeholder: the field, the transcript and the row of controls keep their size and place while a suggestion comes, stands and goes.
- What stands in the way of suggestions is said in Settings alone, with a count on it (user decision), never over a thread.
