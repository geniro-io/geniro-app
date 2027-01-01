---
description: Dictation in the daemon — the speech child, never inventing or losing speech, what is never kept
paths:
  - "apps/daemon/src/v1/speech/**"
  - "apps/daemon/src/utils/resident-worker*"
---

# Dictation

Dictation is recognised on this Mac only (user decision): no cloud engine and no network call of its own. The window's side: `ui-dictation.md`.

## The speech child

- `transcribe-cpp` loads ONLY in the child (`worker/transcriber.ts`, the one file that knows it), never in the daemon: a native crash ends only the child. It ships ESM alone, and swc's CommonJS turns a written `import()` into `require`, so the worker reaches the real one.
- `SpeechProcessService` owns the one child on the embedding child's terms (`utils/resident-worker.ts`), outside `ProcessRegistry`.

## Never invent text

- Whisper writes subtitles' endings over silence. Silero VAD runs first, and with no speech Whisper never starts.
- Whisper is given the speech VAD found and no long pause, in chunks cut at pauses (`worker/speech-chunks.ts`): over a whole recording it invented phrases and dropped real ones. Measure on long recordings with pauses, hesitations and both languages before changing a number there.

## Never lose speech without a word

- Whisper puts a chunk into one language. What is said in another it drops or translates without a word, and a pause does not tell where the language changes, so no cutting rule finds it alone.
- Lost speech is measured by the voice's own rate (`Pace`), learned as it speaks: a fixed number missed what a fast voice lost.
- A chunk that shows no doubt is heard once, whole: parts have worse punctuation, and scraps of hesitation turn into made-up words ("И ещё" became "E isso?").
- Timestamps stay on (`segment`): without them Whisper drops the second language more often, and there is no gap to see.
- Measure a change here on recordings nobody tuned it for: pauses from none to 2 s, a change inside a sentence, fast and slow voices, pure Russian and pure English, silence and noise. Count lost sentences, not only wrong words.
- Partials and the finished recording go through the same function (`hearChunks`), so every way to the text is covered.

## Never keep or log the sound or the words

- A recording lives in memory only: the window's, the daemon's while it passes through, and the child's. A refusal's text never repeats the body, and limits are checked in the service, since the validation pipe logs a value it refuses. The speech child's output is dropped.

## The wait at the end

- The wait shows how far the reading is, never a remaining time: nobody knows it.
