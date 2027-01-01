---
description: show_artifact in the daemon — ids, house style and palette, components, markup check, media, edits, preview, sharing, answers
paths:
  - "apps/daemon/src/v1/agents/**/artifact-*"
  - "apps/daemon/src/v1/agents/**/chat-artifacts*"
  - "apps/daemon/src/v1/mcp/tools/show-artifact/**"
  - "apps/daemon/src/v1/mcp/tools/artifact-answers/**"
  - "apps/ui/src/main/artifact-*"
  - "apps/daemon/src/v1/shares/services/share.service*"
---
# Artifact pages in the daemon

- Publishers of pages are dropped with the run, not at pass end.
- A page is never framed by `srcdoc`, except inside a share envelope. Never add `allow-forms` to its sandbox: the runtime closes a `<dialog>` form itself. Sandbox and CSP: `network-constraints.md`, item 3. A page's serving key is registered with `registerSecret` at its mint site.
- **House style** (`houseStyleBlock`): the page kind is the one exemption (`takesHouseStyle`): never add one the page can write itself.
- **Components** (`utils/artifact-components.ts`; user decisions): a page is built from `<g-*>` tags, free HTML only inside `<g-custom>`. The components sheet sets no text measure (user decision: text and blocks are one width).
- The markup check (`utils/artifact-markup-check.ts`) never refuses (user decision: publish and warn): the agent's receipt opens with the warnings; the user sees no mark.
- The contrast scan of a page's preview leaves what it cannot judge unscored and says so: a missed warning only fails to catch a bad page, a false one makes the agent rework a good one.
- `shareForAgent` re-checks the "Let agents share pages" switch itself, because a kept CLI can hold an older tool description.
