---
description: The React Compiler on the Chats, Teams and App screens — what it compiles, why a value drawn there goes stale, refs, ages and cleanups
paths:
  - "apps/ui/src/renderer/App.tsx"
  - "apps/ui/src/renderer/app/**"
  - "apps/ui/src/renderer/chats/Chats.tsx"
  - "apps/ui/src/renderer/chats/screen/**"
  - "apps/ui/src/renderer/teams/Teams.tsx"
  - "apps/ui/src/renderer/teams/screen/**"
  - "apps/ui/scripts/react-compiler*"
  - "apps/ui/src/renderer/components/use-read-now*"
  - "apps/ui/src/renderer/chats/relative-age*"
  - "apps/ui/src/renderer/chats/use-minute-clock*"
  - "apps/ui/src/renderer/with-cleanup*"
---
# React Compiler

- It compiles the three screens and their parts, nothing else: `REACT_COMPILER_SOURCES` (`apps/ui/scripts/react-compiler.ts`), read by the build and by the specs, so a spec runs the code the app ships. `react-compiler.spec.ts` fails on a component or hook left as written.
- The compiler passes over a hook that calls no other hook, without a word: give it `'use memo'`.
- A compiled component keeps what it drew until an input it names changes, and skips a child whose props are the same. Nothing may be right only because the whole screen redraws:
  - A ref, a store or a stored flag drawn here is read through `useReadNow`. Called in place, the first answer stays.
  - A stable callback that draws or answers during a render names every value it reads in its deps, a value of a later part included. What a later part makes is drawn by a part after it, never through `later`.
  - A child is handed the value, never the ref that holds it.
  - An age ("3m") or a day ("Dec 24, 14:07") is drawn by `RelativeAge`, or by a part that calls `useMinuteNow` itself. Never hand down the words or the minute: `minuteNow` is the last tick, up to a minute behind.
- A ref is named `…Ref`. The compiler knows a ref handed over from another hook by its name alone, and caches `.current` of any other. A ref written while drawing goes through `useWrittenRef`.
- `try … finally` and a `throw` inside a `try` stop it: `withCleanup`, or a function outside the component.
