---
description: Host tools — the in-app browser tools: the browser bridge, new-host approvals, cookie masking, screenshots and snapshots
paths:
  - "apps/daemon/src/v1/browser/**"
  - "apps/daemon/src/v1/mcp/tools/browser-*/**"
  - "apps/daemon/src/v1/agents/**/browser.broker*"
  - "apps/daemon/src/v1/agents/**/host-browser*"
  - "apps/daemon/src/v1/agents/**/event-to-item*"
---

# Host tools — the in-app browser

`browser_*` drives the chat's tabs in Electron main (`BrowserBroker` over `v1/browser`, a leaf module); limits: `network-constraints.md`, item 8.

- `BrowserBridgeService` sends a request to the most recent DESKTOP socket still connected, by socket id only, never a room; a paired device's is refused. It fails at once with no desktop socket, on a timeout well inside cursor's 60 s tool deadline, on abort, on that socket's disconnect and on teardown. A request that waits on a page (`artifactPreview`, `waitFor`) and ends without an answer is cancelled with `browser_cancel` by id, so main stops the work, saves nothing and frees the tab; the user's Stop ends it through `stopWaits(runId)`, and main also drops it when the window that asked reloads, closes, crashes or loses the daemon.
- Every `browser_*` call is auto-approved (`isHostBrowserCall`): the question is the tool's own new-host card. Outside `auto`, opening a host the chat has not approved raises a DEFERRED `approval_request` and answers at once; the verdict records the host, runs the operation and wakes the agent. A navigation an operation causes may only reach the hosts the request carries (`allowedHosts`).
- When `browser_navigate` may answer success, and what `force: true` does: `apps/ui/src/main/AGENTS.md` → _Browser tabs_.
- A name or colour the user set on a tab is never overwritten by an agent. Team members share their run's tabs and jar.
- Cookie values an agent sets are masked in the persisted row by `event-to-item` and registered with the redactor first, whatever sits under a `cookies` key, a refused call's included; a value of 8 characters or more is masked again in a browser tool's result, where a page may print it back, and in any result whose CLI names no tool (claude); `browser_get_cookies` never returns a value.
- `browser_screenshot` saves the png as a run attachment and names its path; it adds an image part only on `view: true`, from a CSS-pixel copy, since a picture in the result is what costs the agent's context. `browser_snapshot`'s page text comes in its untrusted fence, and `PAGE_CONTENT_PREFACE` is the one warning.
- `browser_wait_for` is the one operation that outlives the 18 s and 20 s limits. Main polls the page, and the daemon's request lasts the wait plus a margin. A direct call is cut to the caller CLI's tool-call window; a script's call is not.
- A failed `browser_reply` may carry `failure` (twin: `browser-agent-wire.ts`), which raises the daemon's own flag; a refusal main words itself carries none.
