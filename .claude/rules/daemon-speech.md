---
description: Dictation — the speech child, the recording's way to text, what is never kept, and the window's side of it
paths:
  - "apps/daemon/src/v1/speech/**"
  - "apps/ui/src/renderer/dictation/**"
  - "apps/ui/src/main/speech-model/**"
  - "apps/ui/src/main/microphone-access*"
---
# Dictation

The window records 16 kHz mono. While it records it posts what is not settled yet to `POST /v1/speech/partials` on the loopback daemon and writes the words so far into the message field; at the end it posts the rest to `POST /v1/speech/transcriptions`. Recognition runs on this Mac only (user decision): no cloud engine and no eleventh kind of network call.

## The speech child

- `transcribe-cpp` loads ONLY in the child (`worker/transcriber.ts`, the one file that knows it), never in the daemon: a native crash ends only the child. It ships ESM alone, and swc's CommonJS turns a written `import()` into `require`, so the worker reaches the real one; `speech-worker.boot.spec.ts` and `build-mac.mjs` start the compiled worker to prove it loads.
- `SpeechProcessService` owns the one child on the embedding child's terms (`utils/resident-worker.ts`): detached with `buildChildEnv`, journaled, outside `ProcessRegistry`, closed when idle, on shutdown and from the pidfile and instance-lock hooks.
- One recording is read at a time. A caller that goes away cancels it, a finished recording takes the place of a partial, and a partial that finds the child busy is refused, never queued.

## Never invent text

- Whisper writes subtitles' endings over silence. Silero VAD runs first, and with no speech Whisper never starts: the answer is `no-speech`.
- Whisper is given the speech VAD found and no long pause, in chunks cut at pauses (`worker/speech-chunks.ts`): over a whole recording it invented phrases and dropped real ones. Measure on long recordings with pauses, hesitations and both languages before changing a number there.
- Whisper reads a chunk in one language and drops, or translates, what is said in another: whole sentences were lost (81 and 109 wrong words of 474 and 350 on two mixed recordings). With the language on Auto, `Transcriber.hearChunk` therefore asks each phrase its language and parts the chunk where it changes. Cutting at every pause instead loses nothing either, but turns hesitation into scraps ("И ещё" became "E isso?").
- Partials and the finished recording are cut by the same function, so every way to the text gives the same one: live, a slow Mac, Retry, the time limit, a field that left the screen.

## Never keep or log the sound or the words

- A recording lives in memory only: the window's, the daemon's while it passes through, and the child's. The log carries the length, size, time and character count. A refusal's text never repeats the body, and limits are checked in the service, since the validation pipe logs a value it refuses. The child's output is dropped.

## The model and its updates

- This build pins one model (`main/speech-model/speech-model.manifest.json`), and that file is the only source of a newer one: nothing is looked up on the network. `SpeechModelService` owns the folder.
- A complete model on disk goes on serving whatever its id or revision. When it is not the pinned one, `update` in `SpeechModelState` offers the pinned one in Settings → Voice and `phase` stays `ready`, so dictation never stops for an update. It downloads only on a press (user decision); no one without a model or with voice input off is asked.
- A press leaves `update-pressed` in `speech-models/`, naming the model pressed for: a quit goes on at the next launch, and an app version that pins yet another model asks again. A failure, Cancel and voice input off take the mark away; once the new model is whole there is nothing left to stop, and Cancel does nothing.
- The old folder goes only after the new one is whole, checked and accepted by the daemon, and once `GET /v1/speech/status` names no recording being read with it (`busyModelDir`). A recording in hand is finished by the child that began it.
- The daemon tells the two files of a folder apart by name, since an older app version wrote it: the detector's name holds `vad`, the other `.gguf` is the recogniser. Keep to that in a new manifest.
- A new model comes with the app version that pins it, so with the `transcribe-cpp` that reads it. Before raising `transcribe-cpp` or changing the manifest, check that the new library still loads the model pinned before: people run it until they press Update.
- An older app version on a newer model offers its own pinned one the same way, as "new".

## Text while speaking

- A partial hears the chunk still going on and answers what is `settled` (chunks that are over, each heard whole one last time) and the open `tail`. The window keeps the settled texts and sends the sound from `settledSamples` on. A word cut off by the end of the sound is left out: Whisper makes it up.
- `LiveWords`: a word two hearings in a row agree on stays as it is while the recording goes on. The last text is the settled chunks plus the rest, and replaces the words once at the end (trade-off, user decision): it sets punctuation and a few words better.
- `LiveDraft` tells the dictated characters from the user's. An edit inside the dictated words, or at their end, closes them: they are the user's from then on, later words go on after them, and the last text leaves them alone, a word still open at that moment included. Escape takes out only what was dictated.
- `FieldWriter` writes with the browser's editing commands, so the undo history stays whole; at the end the partials are undone and the text written as one step. A field without the focus gets its value set: never take the focus from another field. Nothing is written while an input method composes.
- Hearing takes at most half of the time. Two hearings in a row over 3 s, or a failed one, end it for this recording, and the text comes when it stops.

## The window's side

- Every `/v1/speech` route is desktop only, and so is the button (`isRemoteRuntime`): a page over plain http has no microphone.
- `Dictation` (`dictation/dictation.ts`) is the window's one recording and lives outside the components. Its words go to the draft it began in, where the caret stood, through the field while it is on screen and through the draft's `rewrite` when it is not, into a notice with Copy when the draft is gone (a member's message box holds its draft only while it is drawn). A failed recording is kept until Retry or Discard, and cancelling a Retry keeps it. A field's key names its draft and stays the same when the field is drawn again.
- A recording whose field leaves the screen ends and is transcribed: the microphone is never on with nothing on screen saying so.
- Dictation never sends (user decision). While it runs, `MessageComposer` takes Escape and Enter ahead of every other handler: Escape cancels it and never stops the agent, Enter finishes, and a key held on does nothing more (`swallowHeldKey`). The final text can be ready some 50 ms after the check mark is pressed, with Send in its place: `finishByPress` keeps the second press of a double one from sending.
- macOS counts the commands agents run as part of Geniro, so a microphone grant covers them (user decision: accept and warn). `AGENTS_MICROPHONE_NOTICE` is said before macOS is asked and beside the setting; never ask for access from a place that has not said it.
- A chosen microphone is asked for with `ideal`, so an unplugged one falls back to the system's.
- The AudioWorklet is a file in `renderer/public/`: Vite inlines a small module as a `data:` URL, which the CSP refuses.
- Never record a real microphone or raise macOS's question in a check: `GENIRO_FAKE_MICROPHONE=<wav>%noloop` (or `denied`) on a stand, ignored by a packaged app.
