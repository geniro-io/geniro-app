---
description: Renderer components — reuse layers, no duplication, directory structure
paths:
  - "apps/ui/src/renderer/**"
---
# Renderer components — reuse & structure

Every styled element goes through the layers in order: token (`renderer-design-system.md`) → primitive (`components/ui/`, `data-slot`, `cva`, `cn()`) → shared component (`components/`) → feature screen (one directory per screen, layout and state wiring only).

- Before adding UI, look for an existing piece in `components/ui/` and `components/`. A pattern that appears in a second place becomes a shared component.
- Import directly (`./ui/button`); no barrel `index.ts` files.
- Every component there gets a co-located `*.stories.tsx` in the same commit (`components/catalog-coverage.spec.ts`; `renderer-stories.md`).
- A helper only specs use lives in `renderer/__tests__/`; `stub-resize-observer.ts` is called by the specs that need it, never suite-wide.

## The one home for…

Never build a second one of these; a surface they do not fit generalises them.

**Names, labels, states**

- Agent name in a line: `agentShortName`; as a heading: `agentDisplayName`; both from what the daemon publishes, never the command line's name. Model name: `useModelNameLookup`, never the id.
- Label: `ui/tag.tsx` (there is no `Badge`). Warning label: `warn-pill`. Waiting count: `count-badge`. Key: `ui/kbd.tsx`.
- State as glyph and word: `state-mark`; as dot and word: `status-dot`. "Needs you": `attention-bar`.
- Fold chevron: `ui/fold-chevron.tsx`. Control chip: `chip`; a trailing `ChipChevron` marks a picker, never a static chip.

**Layout**

- A row on one centre line: `ui/row.tsx`, with no vertical margin on an item. Page header: `page-header`, which draws the one back arrow of a page with a parent, so a screen under it adds none of its own. Whether an edit is saved: `save-state`. Tabs: `tab-strip`. The header of a page of a section: `section-header`. The main menu: `main-menu`, which draws `nav-menu`, or `nav-rail` with that whole menu over the page; the tabs of a section under its header: `section-tabs`. Which project a page shows: `project-filter`. A step through a list ("2 / 6"): `list-pager`.
- A phone page's create button: `create-pill`, a labelled pill over the tab bar, never an icon in the header nor a round button; its list takes `CREATE_PILL_ROOM`. An empty state that already holds the button leaves the pill out.
- A left column the user can put away: `side-column` (`useSideColumnHidden`, `SideColumnToggle`), remembered on the device. Only Chats and Settings have one.
- Right-edge panel: `side-sheet`; where its content is replaced while it stays open, wrap it in `SideSheetHost`, so it moves only when it opens and closes. What leads to another section of the app is a link at the foot (`foot-links.tsx`), never a row; a row opens a part of the same object. Phone bottom sheet: `ui/bottom-sheet.tsx`. Mounted while leaving: `ui/use-presence.ts`. In-place expand: `ui/expand.tsx`.
- A group of a full-width list: `group-band`; how such a list is grouped and ordered: `display-panel` (`DisplayPanelButton`, `PanelChoices`, `PanelProperties`); what it is narrowed to, a chip a condition: `filter-strip`. A person of a team: `person-card` (`layout="row"` for one a line, as on a team's page); one in a chat's team card, `member-row`. A setting that states its value and opens: `ui/value-row.tsx`, its control in place `ValueRowControl`, a one-line text typed in place `ValueRowField` (never a page for one field). Sidebar row: `nav-list-item` (`suspendActivation` while a nested control owns its clicks). Clickable card hover: `card-hover.ts`, a tint only.
- Named section with settings rows: `settings-group` + `SettingsPanelRow`, on every page. An explanation is a "?" (`HelpHint`), never a title tooltip (owner decision 2026-12-17). Side-panel blocks: `panel-section` + `panel-link-row`.
- Numbered steps the user follows: `numbered-steps`.
- A list that grows with use shows its newest few with `show-all`, or moves into a dialog.
- A way to another section of the app is a plain link under the page's content, saying what waits or lives there (a count), on a phone too; never a menu row, since a row opens a page of the section one is in. A control of the page's own head (open its tasks, its team) is not such a row.

**Loading, empty, errors**

- First answer: `load-state` (`DataState`): never a loader text of its own, an empty state before the answer, or a blank pane. Stand-in: `ui/skeleton.tsx`. Nothing here: `empty-state`. One read that comes back after a failure: `use-retried-read` (every hook of it); a picture that failed: `unread-picture`.
- Dismissible error: `error-banner`; `error-text` only for a form field. Technical text (a path, a parser line) goes behind `error-details`, never into the sentence; the daemon sends it in `fields[detail]` (`shared/error-detail.ts`).

**Input**

- Dropdown: `select`, never a native `<select>`; specs open `[data-menu-trigger]` and read `[role="option"]`. Time and date: `ui/time-field.tsx`, `ui/date-field.tsx`, never native inputs, whose popups ignore the tokens.
- A setting that may name one model for its work: `ModelChoiceRows` (`settings/model-choice-rows.tsx`), one select of a fixed width and, below it, the model and its account as rows, so a changed choice moves nothing above. What an account's limit or lapsed sign-in stops: `background-holds` with `background-choice`, in Activity and on the Learn from finished chats page alike.
- An agent's run settings: `TargetSelect`, `ChoiceModelSettings`, `ApprovalModeSelect`, never separate pickers. An axis the storage lacks is left out; a value from a level above passes `inherited`.
- Mutually exclusive options that are the screen's subject: `segmented-control`; ones that each open a panel of their own below: `TabStrip`, with its `tabpanel`; a filter with counts: `quick-filters`, never on the chat list, which has one button; answer options: `option-list`, never `chip`.
- Search box: `SearchField`. Prompt text: `expandable-textarea`. Code: `ui/code-editor.tsx` over `CodeBlock`'s highlighter.
- A value that differs from what it is based on: `OwnValue` (`ui/value-row.tsx`), bold with what stands below it, its control always live, and one reset for all of them; never an Override button that unlocks a faded one. Commit marking: `commit-marking-row`.

**Actions**

- What becomes of a changed draft whose earlier press already made its record: `made-choice`, over `createOnce` of `renderer/repeated-create.ts`.
- Asking before an action: `confirm-dialog` or `confirm-action-button`, never a second press on the same button; a question that changes while it is open asks anew, from Cancel, and `asks` names what is confirmed where the words can stay the same. One action with choices: `split-button`. Clipboard: `copy-button`.
- Tooltip: a plain `title`, drawn by the one `TooltipLayer`, which opens none after a press until the pointer moves away. A page's own heading, its Back and a block that is one big press take none; a heading that is cut does (`use-text-cut.ts`). A tip with controls or a reading: `hover-popover`. A panel opened by hover: `use-pointer-grace`, never a close timer. A `title` that repeats words standing on the element in full draws no tip.
- A press target on a phone: `ui/touch-reach.ts`.

**Content**

- Images: `image-viewer` / `ZoomableImage`, never a second lightbox. Command output: `ansi-text`, colours from `--ansi-*` only.
- Long text in a row: `clamped-text`; edited elsewhere: `read-only-text`, never a disabled editor; in a window: `markdown-editor-dialog`. A local file: `chats/file-viewer.tsx`.
- Linear's or Jira's logo: `tracker-mark`, the vendor's own files for each theme, never recoloured, framed, faded or under 16px, and always beside a name or a key. What may hold one fades by `fade-but-logo-*`, never by `opacity-*`.
- An MCP server: `mcp-server-row`; its listing: `mcp-dialog-button`. The bar over a foldable group of a list, with the group's own switch: `group-bar`, whose rows are `inline` (one line in columns from 760px of `@container/connections`, two below).

**State**

- Callbacks: `useLatestCallback`, never `useCallback` (eslint bans it): a kept closure holds its render's scope, and the chain of them leaks every earlier render. A `useMemo` holding an inline function is the same leak. Deps name what the callback calls, never an object a hook builds afresh.
- A boolean the user set: `use-persisted-flag`; inside a chat thread `chats/thread-ui-memory.ts`.

## Daemon types

- Never restate a daemon wire type: import it from `autogenerated/`, and derive renderer concepts from it (`Pick<Team, …>`). `shared/contracts.ts` is Electron-internal and holds no daemon shape but `ShareDestination`.
- REST goes through `createDaemonApis(handle)` (`daemon-api.ts`), WebSocket through `daemon-client.ts`.
