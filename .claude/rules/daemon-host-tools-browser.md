---
description: Host tools — the in-app browser tools: the browser bridge, new-host approvals, cookie masking, screenshots and snapshots
paths:
  - "apps/daemon/src/v1/browser/**"
  - "apps/daemon/src/v1/mcp/tools/browser-*/**"
  - "apps/daemon/src/v1/agents/**/browser.broker*"
  - "apps/daemon/src/v1/agents/**/host-browser*"
  - "apps/daemon/src/v1/agents/**/event-to-item*"
  - "apps/ui/src/main/browser/browser-agent-wire*"
---
# Host tools — the in-app browser

The limits of the in-app browser: `network-constraints.md`, item 8.

- `BrowserBridgeService` sends a request to the most recent DESKTOP socket still connected, by socket id only, never a room; a paired device's is refused.
- Every `browser_*` call is auto-approved (`isHostBrowserCall`): the question is the tool's own new-host card.
- A failed `browser_reply` may carry `failure`, parsed by the twin `browser-agent-wire.ts`.
