<!--
One template for every pull request — maintainers, contributors and AI agents
alike. Keep the headings; delete only the hint comments.

The PR TITLE becomes the commit on `develop` (squash-merged) and decides the
release version, so use the conventional format: `type(scope): subject`.
  Good: fix(ui): keep the composer focused after send
        feat(daemon): add a codex model picker
  Bad:  fix #123 / update stuff / WIP

Open it as a draft while it is still in progress. See CONTRIBUTING.md.
-->

## Why

<!-- The problem this solves, or what was asked for, in a sentence or two. Link the issue. -->

<!--
A PR titled fix: ... or fix(...): ... also adds one visible line per defect or request it covers:
Defect source: <#PR that introduced it | older code | new request | stand> · severity: high | medium | low · found by: <user | review | QA | CI | author> · known before that merge: yes | no
  #PR: give the number whenever git history can find it
  older code: only when no PR can be found
  new request: not a defect, the ask changed
  stand: a defect of the local stand or test tooling, not of the product
  high: a main flow is broken, data is lost or access is exposed
  medium: people meet it in normal use but can work around it; low: anything less
  found by: who noticed it first
  known before that merge: whether the defect was already known when the named PR merged; "no" when none is named
-->

Closes #

## What changed

<!-- The change itself, and why this approach. Point at anything a reviewer should look at closely. -->

## How it was verified

<!-- What you ran and what you checked by hand. For a UI change, add before/after screenshots or a short recording. -->

## Not in this PR

<!-- Optional: what you deliberately left out, known limits, follow-ups. Write "nothing" if there is none. -->

## AI assistance

<!-- Name the agent that wrote some or all of this (Claude Code, Codex, Cursor, …), or write "none". -->

## Checklist

- [ ] `pnpm full-check` passes locally
- [ ] Tests cover the new or changed behaviour
- [ ] A changelog fragment is added in `changelog/unreleased/`
- [ ] I've read the whole diff and can explain every change in it
- [ ] Docs (the feature's page under `docs/features/`, `README.md` for a headline feature, `AGENTS.md`) are updated if behaviour changed
