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

Every pull request adds exactly one fragment, `changelog/unreleased/<short-slug>.md` (the slug names the change, e.g. `whats-new-dialog.md`). The app shows these notes after an update and in Settings → What's new, so they are written for the person using Geniro.

## Writing a fragment

```markdown
### New

- **What's new:** after an update, Geniro shows what changed since the version you last saw

  The first launch after an update opens a short note with every new feature, improvement and fix since the version you had before. Close it and it stays closed until the next update.

### Fixed

- The context readout keeps answering while a codex agent works
```

- Only `### New`, `### Improved`, `### Fixed` and `### Internal` headings, in that order, each followed by `- ` entries. Nothing else: no title, no version, no date.
- Every `New` entry carries a description: one short paragraph under its line, indented two spaces (a blank line before it is fine), saying what the feature is and why a user wants it. A fragment's New entry without one fails `pnpm changelog:check` with its file and line. `Improved`, `Fixed` and `Internal` entries are one line; a description there is allowed but rarely needed. `CHANGELOG.md` takes a New entry without a description, because the seeded history has only pull request titles and is never invented.
- `New`: something a user can do that they could not before. `Improved`: an existing feature works better or faster. `Fixed`: something that was broken works. `Internal`: a change nothing user-visible (refactor, tests, CI, docs, agent rules) — it is listed in Settings but never in the after-update dialog.
- One line per entry, in plain words a user would use, saying what they get, not how it was built. No file names, code identifiers, PR numbers, issue numbers or team talk. Inline `` `code` `` and `**bold**` render, in the line and the description; a leading `**Feature:**` names the area.
- A PR that changes several things lists each under its kind in the same fragment. A follow-up commit on an open PR edits that PR's fragment rather than adding a second one.

## What never to do in a feature PR

- Never edit `CHANGELOG.md`, and never write a version or a date anywhere: the version is cut by semantic-release only after the merge.
- Never rename or move another PR's fragment.
- Never write a release note (`changelog/releases/`): it is written once per stable release, below.

## Release notes

Every stable release carries one hand-written note on top of the fragments: `changelog/releases/<YYYY-MM-DD>/notes.md`, its pictures beside it. The app's What's new dialog and Settings → What's new show it above that release's changes, and it opens the release's GitHub page.

- **Drafting.** On request an agent runs `pnpm changelog:changes` (every fragment no stable carries yet, by kind, with the PR that added it), reads those fragments and the PRs behind the New ones, picks the highlights, writes the note from the template below, shoots each highlight on a stand seeded with `--seed readme` (as `scripts/brand/shoot.mjs` does), and opens a PR into `develop`, `docs(release): notes for the next stable`, adding the folder and its own Internal fragment. The maintainer edits and merges it, then opens the release PR `develop` → `main` and merges it with **Create a merge commit**.
- **Template** (free markdown; headings, paragraphs, lists, bold, inline code, links and local pictures; no raw HTML, no remote pictures; written in English like the app):

  ```markdown
  One line that sums up the release.

  ## Highlights

  ### <Feature name>
  What it is and why a user wants it, in a short paragraph.

  ![What the picture shows](picture.png)

  ## Improved
  - …

  ## Fixed
  - …
  ```

- **Pictures**: `.png`, `.jpg` or `.webp`, at most 500 KB each, in the note's own folder. The build imports them as assets (`changelogModule`), so the app shows them offline under its `img-src 'self' data:`; a packaged build serves them as `file:` URLs, which the markdown sanitizer would blank, so `ReleaseNote` passes exactly those addresses to `MarkdownContent`'s `trusted` and no other `file:` source passes. A picture the bundle did not carry is never fetched, its caption stands in its place. The GitHub body points them at `raw.githubusercontent.com/geniro-io/geniro-app/<tag>/…`.
- **The gate.** `pnpm changelog:check` refuses an empty note, raw HTML, a missing picture, a wrong type, one over 500 KB, a remote or absolute address, and a picture written as a reference (`![a][r]` with `[r]: …`), whose address it could not read inline. A stable is never tagged without a note added since the previous stable: the `Release notes` check on a PR into `main`, and `scripts/release/guard-stable.mjs` again in the release workflow, which also refuses a push to `main` that is not a merge commit once `develop` exists (a squash or rebase of `develop` would leave its beta tags out of `main`).
- **A hotfix** (`hotfix/<slug>` from `main`, PR into `main` with a merge commit) carries a fragment and a short note too.
- `pnpm changelog:fold` is never run without the maintainer's explicit word: the history in `CHANGELOG.md` and the fragments under `changelog/unreleased/` stay where they are.

## How versions are resolved

- A fragment resolves to two tags (`apps/ui/scripts/changelog.ts`, `resolveChangeReleases`): `beta`, the lowest `vX.Y.Z-beta.N` containing the commit that added it, and `stable`, the lowest `vX.Y.Z`; its date is that tag's. It belongs to its stable, else to its beta (a release marked `prerelease`), else it is "Not released yet" (not tagged yet, a shallow clone or no git). Any other pre-release tag is ignored.
- A release note resolves the same way to its stable; a note no stable carries yet (only a beta, or not tagged) sits on the "Not released yet" group.
- `pnpm changelog:changes` lists every fragment whose `stable` is null; `node apps/ui/scripts/changelog-cli.ts release-body <tag>` writes a release's GitHub body: a stable's note (pictures at the tag) and "All changes in <version>" with one `<details>` per kind, or a beta's own changes; Internal is left out of both.
- The renderer gets the parsed changelog at build time from the `virtual:geniro-changelog` module (`changelogPlugin`, registered in `electron.vite.config.ts`, `vitest.config.ts` and `.storybook/main.ts`). It is compiled into the bundle, so the app reads it offline and makes no network call for it.
- `CHANGELOG.md` holds released history, newest first, `## <x.y.z> — <YYYY-MM-DD>` per release with the same section headings and descriptions. Its format is strict: `pnpm changelog:check` and the `scripts/changelog.spec.ts` suite parse it and every fragment, and a malformed line fails CI with its file and line.

## Folding

`pnpm changelog:fold` moves every released fragment into `CHANGELOG.md` under its version, descriptions included, and deletes it; unreleased fragments stay. It is deterministic and idempotent, and runs in a pull request of its own (`docs(changelog): fold released fragments`), never inside a feature PR, so parallel PRs never touch the same lines. The app does not depend on it: an unfolded fragment already shows under its release.

## The app side

- "What's new" opens once per update to a STABLE version in a packaged build (`renderer/changelog/use-whats-new.ts` over `planWhatsNew` in `shared/changelog.ts`) with every stable release after `Settings.lastSeenChangelogVersion` up to the running version, Internal left out: the range from the last seen version to the running one on top, then each release that has a note — the note (`components/release-note.tsx` `ReleaseNote`, over `chats/markdown-content.tsx` with an image renderer limited to the bundled pictures), then "All changes in <version>" with New / Improved / Fixed folded to their counts (`ReleaseChanges`) — and the older releases without a note as every change in one list per kind, each tagged with its release and its description under it (`components/changelog-digest.tsx`). A beta never opens it and never records a version, so the next stable's dialog covers everything since the last stable seen. It is a centred 680px dialog, and it reads the version from the running process (`getStatus().appVersion`), never from the update state, whose `currentVersion` names a staged release once an update waits for the restart. Closing it records the running version. A fresh install that has not finished onboarding, a downgrade, or releases with only Internal entries record it without opening anything; a profile with no record yet sees only the running version's notes. An unpackaged build neither opens it nor writes the key.
- Settings → What's new (`settings/changelog.tsx`, `changelogParts`) shows the whole changelog with search (lines, descriptions and notes), a kind filter and a jump to any version side by side. On a beta a **Beta** block stands on top: "Beta <version>", "Changes since <last stable>", every beta's changes by kind. Then the releases with a note, each open with its note over its changes, then **Earlier releases**, folded, holding every release without one exactly as the page drew them before (newest first behind Show all); a search, a kind or a jump into it opens the fold. A build with no note at all draws the list unfolded.
