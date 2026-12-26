---
description: Dictation — the speech child, the recording's way to text, what is never kept, and the window's side of it
paths:
  - 'apps/daemon/src/v1/speech/**'
  - 'apps/ui/src/renderer/dictation/**'
  - 'apps/ui/src/main/speech-model/**'
  - 'apps/ui/src/main/microphone-access*'
---

# Dictation

The window records 16 kHz mono. While it records it posts what is not settled yet to `POST /v1/speech/partials` on the loopback daemon and writes the words so far into the field; at the end it posts the rest to `POST /v1/speech/transcriptions`. Recognition runs on this Mac only (user decision): no cloud engine and no eleventh kind of network call.

## The speech child

- `transcribe-cpp` loads ONLY in the child (`worker/transcriber.ts`, the one file that knows it), never in the daemon: a native crash ends only the child. It ships ESM alone, and swc's CommonJS turns a written `import()` into `require`, so the worker reaches the real one; `speech-worker.boot.spec.ts` and `build-mac.mjs` start the compiled worker to prove it loads.
- `SpeechProcessService` owns the one child on the embedding child's terms (`utils/resident-worker.ts`): detached with `buildChildEnv`, journaled, outside `ProcessRegistry`, closed when idle, on shutdown and from the pidfile and instance-lock hooks.
- One recording is read at a time. A caller that goes away cancels it, a finished recording takes the place of a partial, and a partial that finds the child busy is refused, never queued.

## Never invent text

- Whisper writes subtitles' endings over silence. Silero VAD runs first, and with no speech Whisper never starts: the answer is `no-speech`.
- Whisper is given the speech VAD found and no long pause, in chunks cut at pauses (`worker/speech-chunks.ts`): over a whole recording it invented phrases and dropped real ones. Measure on long recordings with pauses, hesitations and both languages before changing a number there.
- The words to spell (`hintOf`) are the first given ones that fit Whisper's prompt, 223 tokens. Past that the library drops the end of the list itself, and with it the full stop that keeps the text's punctuation.
- Given such words, Whisper now and then makes up to a page of text up for one "Mm.". What nobody could have said in that time (`isSayable`) is heard again without them.

## Never lose speech without a word

- Whisper puts a chunk into one language. What is said in another it drops, or translates, and says nothing of it: with pauses of 0.2–0.6 s between two languages, a third of the sentences were gone. A pause does not tell where the language changes, so no cutting rule finds it alone.
- The loss shows in the answer: too few letters for the seconds of speech the detector found, or a gap between Whisper's own times (`worker/missed-speech.ts`). People speak twofold faster or slower than each other, so the measure is the voice's own rate (`Pace`), learned as it speaks; a fixed number missed what a fast voice lost.
- `Transcriber.completed` hears such a chunk again in parts: first at its pauses, then where a hearing in either language starts or stops a sentence. Once a recording has changed its language, every chunk of more than one sentence is checked this way, since a translated sentence has as many letters as a kept one. A chunk that shows no doubt is heard once, whole: parts have worse punctuation, and scraps of hesitation turn into made-up words ("И ещё" became "E isso?").
- The parts replace the whole only when they hold a phrase in the other language on top of it (`holdsMore`), or a sentence said twice (`repeatsIt`). More of the same is no proof: for scraps of sound Whisper makes up "Thank you." and subtitles' credits.
- Without a pause the quietest moment near a border is often inside a word ("Отключи" lost "От" and read "включи"). Parts cut there share the sound around the cut; where there is a pause they do not, since a scrap of the next sentence makes Whisper invent words. The borders are the whole hearing's own first: told to write in the other language, Whisper gives round or repeated times.
- A part takes the reading of the same words from a hearing of the whole when that one is fuller (`fullerOf`): same place, same language, a word or two more.
- The detector ends a segment every 12 s of unbroken speech, wherever that falls. Such pieces are joined first (`unbroken`) and cut by one rule, live and at the end, and the sentence a cut fell into goes over to the next chunk whole (`carried`).
- A recording is never heard twice in the same place and language (`Recording.heard`).
- Speech that got no words even then is told: `missed` in both answers, and a notice over the field asks to read the message.
- Timestamps stay on (`segment`): without them Whisper drops the second language more often, and there is no gap to see.
- Measure a change here on recordings nobody tuned it for: pauses from none to 2 s, a change inside a sentence, fast and slow voices, pure Russian and pure English, silence and noise. Count lost sentences, not only wrong words.
- Partials and the finished recording go through the same function (`hearChunks`), so every way to the text is covered: live, a slow Mac, Retry, the time limit, a field that left the screen. The open tail of a partial is heard once and not checked; it is checked when it settles.

## Never keep or log the sound or the words

- A recording lives in memory only: the window's, the daemon's while it passes through, and the child's. The log carries the length, size, time, character count and how many words were given to spell, never one of them. A refusal's text never repeats the body, and limits are checked in the service, since the validation pipe logs a value it refuses. The child's output is dropped.

## The model and its updates

- This build pins one model (`main/speech-model/speech-model.manifest.json`), and that file is the only source of a newer one: nothing is looked up on the network. `SpeechModelService` owns the folder.
- A complete model on disk goes on serving whatever its id or revision. When it is not the pinned one, `update` in `SpeechModelState` offers the pinned one in Settings → Voice and `phase` stays `ready`, so dictation never stops for an update. It downloads only on a press (user decision); no one without a model or with voice input off is asked.
- A press leaves `update-pressed` in `speech-models/`, naming the model pressed for: a quit goes on at the next launch, and an app version that pins yet another model asks again. A failure, Cancel and voice input off take the mark away; once the new model is whole there is nothing left to stop, and Cancel does nothing.
- `modelBytes` is the installed model alone. `leftoverBytes` is what a failed update keeps beside it: the downloader deletes the damaged file itself, and a file that passed its check stays, since the next try takes it as it is.
- The old folder goes only after the new one is whole, checked and accepted by the daemon, and once `GET /v1/speech/status` names no recording being read with it (`busyModelDir`). A recording in hand is finished by the child that began it.
- The daemon tells the two files of a folder apart by name, since an older app version wrote it: the detector's name holds `vad`, the other `.gguf` is the recogniser. Keep to that in a new manifest.
- A new model comes with the app version that pins it, so with the `transcribe-cpp` that reads it. Before raising `transcribe-cpp` or changing the manifest, check that the new library still loads the model pinned before: people run it until they press Update.
- An older app version on a newer model offers its own pinned one the same way, as "new".

## Text while speaking

- A partial also says where the last speech in its sound ended (`spokenSamples`), by the detector: a level in the window would take steady noise for speech and quiet speech for a pause.
- A partial hears the chunk still going on and answers what is `settled` (chunks that are over, each heard whole one last time) and the open `tail`. The window keeps the settled texts and sends the sound from `settledSamples` on. A word cut off by the end of the sound is left out: Whisper makes it up.
- `LiveWords`: a word two hearings in a row agree on stays as it is while the recording goes on. The last text is the settled chunks plus the rest, and replaces the words once at the end (trade-off, user decision): it sets punctuation and a few words better.
- Text selected when the recording starts stays until the first words and gives way to them, as to typed ones; Escape and silence leave it, or bring it back. The one exception is a selection the app made itself: a queued message opens for editing with its text selected, and until the user touches that selection the words go after the text (`DictationPlace.appends`).
- `LiveDraft` tells the dictated characters from the user's. An edit inside the dictated words, or at their end, closes them: they are the user's from then on, later words go on after them, and the last text leaves them alone, a word still open at that moment included. Escape takes out only what was dictated.
- `FieldWriter` writes with the browser's editing commands, so the undo history stays whole; at the end the partials are undone and the text written as one step. A field without the focus gets its value set: never take the focus from another field. Nothing is written while an input method composes. While the user has tabbed to a control beside the field (`:focus-visible`), `lendFocus` gives the field the focus for the length of one live write and hides those focus events. While that control is held down (`:active`) the write waits for the next words, since a control that loses the focus loses its press. The microphone starts on `pointerdown` and leaves with it, so it cancels that event; otherwise the rest of the press gives the focus to whatever comes under the pointer.
- Hearing takes at most half of the time. Two hearings in a row over 3 s with nothing settled in them, or a failed one, end it for this recording, and the text comes when it stops, which the field says (`textAtEnd`). Settling takes longer by itself, so it does not count.

## The wait at the end

- The child tells how far it is in two steps: `reading`, once through, and `checking`, the hearing again of doubtful places, which takes most of the time. `GET /v1/speech/status` gives it as `progress`; the window asks once a second from the second second on, so a short wait shows no figures. Never a remaining time: nobody knows it.

## The window's side

- Every `/v1/speech` route is desktop only, and so is the button (`isRemoteRuntime`): a page over plain http has no microphone.
- `Dictation` (`dictation/dictation.ts`) is the window's one recording and lives outside the components. Its words go to the draft it began in, where the caret stood, through the field while it is on screen and through the draft's `rewrite` when it is not, into a notice with Copy when the draft is gone (a member's message box holds its draft only while it is drawn). A failed recording is kept until Retry or Discard, and cancelling a Retry keeps it. A field's key names its draft and stays the same when the field is drawn again.
- A recording whose field leaves the screen ends and is transcribed: the microphone is never on with nothing on screen saying so.
- Dictation never sends, but for a user who turned on **Send after a pause** (user decisions; off by default). `Dictation.endAtPause` then ends the recording `SEND_AFTER_SECONDS` after the last speech, once some speech is settled, and presses Enter in the field when the last text is there, so the message is sent or queued as the user's own press would. `senderOf` is the one place that says when it may: only a `MESSAGE_FIELD`, started by a short press, neither typed into nor left for another field, and not begun by ⌘D while the user was typing in another field (`Run.astray`): those words may be meant for that place. In a field for a secret (`input[type=password]`, or `data-secret` while it is shown) ⌘D starts nothing anywhere. A press to finish, a lost microphone, the time limit, a failure, missed speech and words after the pause only write. `active.sends` says on screen that a pause will send, and goes the moment it no longer will.
- The kinds of field (`DictatedFieldKind`): a message field, and `FIELD_KINDS` for an answer, an edited text and a plain one (`dictation/field-dictation.tsx`), which nothing sends or saves by itself. Such a field's Save or Submit waits while it is dictated into (`useDictatingInto`), or it would take a text half said. Escape and Enter are taken from the whole dialog that holds the field, so it stays open. The room a recording takes is there before it starts, so starting or cancelling one moves nothing: the row of actions keeps its place under it (`DictatedActions`), and an answer's microphone stands in a row under the text wherever a recording would not fit beside it. A recording is always on screen (`useRecordingInSight`; in a card with pinned buttons, `use-keep-field-in-view.ts`).
- The names around a field come from `NamesAroundContext` (`names-around.ts`), read when a recording starts: the project, branch, members and changed files, after the user's own words, 40 in all. A surface that knows only some gives only those. A branch named by an id is left out: nobody says it, and it takes a tenth of the prompt.
- While it runs, the field takes Escape and Enter ahead of every other handler: Escape cancels it and never stops the agent, Enter finishes, and a key held on does nothing more (`swallowHeldKey`). Send takes the check mark's place when the last text lands, and a person who pressed twice has not read it: for `LANDED_MS` from that moment (`hasJustLanded`, never from the press) Enter and what is marked `data-sends` do nothing in that field, and `SendHeldContext` makes those presses look and read as unavailable (`aria-disabled`, so the focus stays). A new way to send goes through `SendButton` or `QueueButton`. Stop, and any button that sends nothing, is never held. After it Enter is an ordinary send.
- macOS counts the commands agents run as part of Geniro, so a microphone grant covers them (user decision: accept and warn). `AGENTS_MICROPHONE_NOTICE` is said before macOS is asked and beside the setting; never ask for access from a place that has not said it.
- A chosen microphone is asked for with `ideal`, so an unplugged one falls back to the system's.
- The AudioWorklet is a file in `renderer/public/`: Vite inlines a small module as a `data:` URL, which the CSP refuses.
- Never record a real microphone or raise macOS's question in a check: `GENIRO_FAKE_MICROPHONE=<wav>%noloop` (or `denied`) on a stand, ignored by a packaged app.
