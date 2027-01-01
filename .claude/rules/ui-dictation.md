---
description: Dictation in the window — the words while speaking, the field, sending after a pause, the model's update
paths:
  - "apps/ui/src/renderer/dictation/**"
  - "apps/ui/src/main/microphone-access*"
  - "apps/ui/src/main/speech-model/**"
  - "apps/ui/src/renderer/settings/voice*"
  - "apps/daemon/src/v1/speech/speech.types.ts"
  - "apps/ui/src/renderer/chats/send-button*"
  - "apps/ui/src/shared/dictation*"
---
# Dictation in the window

## The model and its updates

- This build pins one model in `main/speech-model/speech-model.manifest.json`, the only source of a newer one: nothing is looked up on the network.
- An update of the model downloads only on a press (user decision).
- In a new manifest the detector's file name holds `vad`: the daemon tells the two files of a folder apart by name, as an older app version may have written it.
- Before raising `transcribe-cpp` or changing the manifest, check that the new library still loads the model pinned before: people run it until they press Update.

## Text while speaking

- The end of the last speech in a partial is the detector's (`spokenSamples`): a level measured in the window would take steady noise for speech and quiet speech for a pause.
- A word cut off by the end of a partial's sound is left out: Whisper makes it up.
- The last text replaces the words once at the end (trade-off, user decision): it sets punctuation and a few words better.
- `FieldWriter` writes with the browser's editing commands, so the undo history stays whole. Dictation never takes the focus from another field.

## The window's side

- Dictation never sends, but for a user who turned on **Send after a pause** (user decisions; off by default).
- A new way to send goes through `SendButton` or `QueueButton`, which are held for a moment after dictated text lands: a person who pressed twice has not read it.
- macOS counts the commands agents run as part of Geniro, so a microphone grant covers them (user decision: accept and warn). `AGENTS_MICROPHONE_NOTICE` is said before macOS is asked and beside the setting; never ask macOS for the microphone from a place that has not said it.
- The AudioWorklet is a file in `renderer/public/`: Vite inlines a small module as a `data:` URL, which the CSP refuses.
- Never record a real microphone or raise macOS's question in a check: `GENIRO_FAKE_MICROPHONE=<wav>%noloop` (or `denied`) on a stand, ignored by a packaged app.
