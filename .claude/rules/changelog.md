---
description: The changelog — one fragment per change, one release note per stable release, the CHANGELOG.md format, how versions are resolved, folding
paths:
  - "CHANGELOG.md"
  - "changelog/**"
  - "apps/ui/scripts/changelog*"
  - "apps/ui/src/shared/changelog*"
  - "apps/ui/src/renderer/changelog/**"
  - "apps/ui/src/renderer/settings/changelog*"
  - "apps/ui/src/renderer/components/changelog-*"
  - "apps/ui/src/renderer/components/release-note*"
  - "scripts/release/**"
---
# Changelog

Every pull request adds exactly one fragment, `changelog/unreleased/<short-slug>.md`. The app shows these notes to the person using Geniro.

## Writing a fragment

```markdown
### New

- **What's new:** after an update, Geniro shows what changed since the version you last saw

  The first launch after an update opens a short note with every new feature since the version you had before.

### Fixed

- The context readout keeps answering while a codex agent works
```

- Only `### New`, `### Improved`, `### Fixed`, `### Internal`, in that order, each followed by `- ` entries. No title, version or date.
- `New`: something a user can do that they could not before; each entry carries a short description under it, indented two spaces. `Improved`: an existing feature works better. `Fixed`: something broken works. `Internal`: nothing user-visible (refactor, tests, CI, docs, agent rules).
- One line per entry, in a user's words, saying what they get. No file names, identifiers, PR numbers or team talk. A leading `**Feature:**` names the area.
- A follow-up commit edits the PR's own fragment. Never rename or move another PR's.
- Never in a feature PR: `CHANGELOG.md`, a version, a date, a release note.

## Release notes

Every stable carries one hand-written note, `changelog/releases/<YYYY-MM-DD>/notes.md`, its pictures beside it.

- **Drafting**, on request: run `pnpm changelog:changes`, read the fragments and the PRs behind the New ones, write the note, shoot the highlights on a stand (`--seed readme`), and open a PR into `develop` titled `docs(release): notes for the next stable` with its own Internal fragment.
- **Shape**: one summary line; `## Highlights` with `### <Feature>`, a paragraph and a picture each; `## Improved`; `## Fixed`. Markdown in English; no raw HTML, no remote or reference-style pictures; `.png`, `.jpg` or `.webp` up to 500 KB in the note's folder. `pnpm changelog:check` refuses the rest.
- **Channels.** Every merge into `develop` publishes a beta, `vX.Y.Z-beta.N` (only the newest are kept); a stable `vX.Y.Z` is cut only when the maintainer merges the release PR `develop` → `main` with a merge commit and a new release note. After it the workflow opens `back-merge/vX.Y.Z` → `develop`, which the maintainer merges with a merge commit, and no beta is cut until then. The logic lives in `scripts/release/`.
- **The gate**: a stable is never tagged without a note added since the previous one (the `Release notes` check and `scripts/release/guard-stable.mjs`), nor from a push to `main` that is not a merge commit: a squash or rebase of `develop` would leave its beta tags out of `main`.
- A hotfix (`hotfix/<slug>` from `main`, into `main` by PR with a merge commit, merged back like any release) carries a fragment and a short note too. When the day's folder is taken, its note goes under the next free date: the version comes from the tag, never from the folder.
- The app shows bundled pictures only: `ReleaseNote` passes exactly those `file:` addresses as `trusted`, and a missing picture is never fetched.

## Versions and folding

- A fragment resolves to the lowest beta and stable tag containing the commit that added it (`apps/ui/scripts/changelog.ts`), at build time, compiled into the bundle: the app makes no network call for it.
- `CHANGELOG.md` is released history in a strict format; a malformed line fails CI with its file and line.
- `pnpm changelog:fold` is never run without the maintainer's explicit word, and only in a pull request of its own.

## The app side

- What's new opens once per update to a STABLE version in a packaged build, over every stable since `Settings.lastSeenChangelogVersion`. A beta never opens it and never records a version. It reads the version from the running process, never from the update state, whose `currentVersion` names a staged release. A fresh install, a downgrade or Internal-only releases record without opening.
- The window shows every `###` under `## Highlights` of those releases, in full, with its first picture. Without that heading a note shows nothing there: a patch note leaves it out, and its changes are listed (five at most) only when no other release has a highlight.
- The window of 1.450.0 and 1.451.0 showed one highlight, so a record of either is read as 1.449.0 once (`ONE_HIGHLIGHT_DIALOG` in `shared/changelog.ts`).
