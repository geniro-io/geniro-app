---
description: Dictation in the daemon — the speech child, never inventing or losing speech, what is never kept
paths:
  - "apps/daemon/src/v1/speech/**"
---

# Dictation

The window records and posts to the loopback daemon: `POST /v1/speech/partials` while it records, `POST /v1/speech/transcriptions` at the end. Recognition runs on this Mac only (user decision): no cloud engine and no network call of its own. The window's side: `ui-dictation.md`.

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

## The wait at the end

- The child tells how far it is in two steps: `reading`, once through, and `checking`, the hearing again of doubtful places, which takes most of the time. `GET /v1/speech/status` gives it as `progress`; the window asks once a second from the second second on, so a short wait shows no figures. Never a remaining time: nobody knows it.

