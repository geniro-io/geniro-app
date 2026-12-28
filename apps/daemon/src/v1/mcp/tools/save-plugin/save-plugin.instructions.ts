/** A whole plugin that checks by itself, as an agent is shown it: one agent step, no script behind it. */
export const SELF_RUNNING_PLUGIN: Readonly<Record<string, string>> = {
  'plugin.yaml': `name: Day summary
command: node "$GENIRO_PLUGIN_DIR/show.mjs"
view:
  - { id: root, component: Text, text: { "@path": /data/line } }
buttons:
  - id: check
    agent:
      id: work
      model: haiku
      prompt: prompt.md
      result: result.schema.json
      tools: { "geniro:linear": [list_issues] }
      records: ["skip:"]
  - id: not_needed
    command: node "$GENIRO_PLUGIN_DIR/skip.mjs"
    env: { PLUGIN_ID: "/items/*/id" }
schedule: { press: check, days: [mon, tue, wed, thu, fri], times: ["08:30"] }
message:
  from: check
  title: Day summary
  items: /items
  buttons: [{ press: not_needed, label: Not needed }]
`,
  'prompt.md': `Read my open issues with list_issues and pick up to four to do today.
Leave out each one whose id has a kept value "skip:<id>".
`,
  'result.schema.json': `{"type":"object","required":["items"],"properties":{"items":{"type":"array","items":{"type":"object","required":["id","title"],"properties":{"id":{"type":"string"},"title":{"type":"string"},"note":{"type":"string"},"task":{"type":"string"}}}}}}
`,
  'show.mjs': `import { readFileSync } from 'node:fs';
const { records } = JSON.parse(readFileSync(process.env.GENIRO_PLUGIN_DATA_FILE, 'utf8'));
console.log(JSON.stringify({ line: records.length + ' marked not needed' }));
`,
  'skip.mjs': `import { appendFileSync } from 'node:fs';
const kept = { key: 'skip:' + process.env.PLUGIN_ID, value: true };
appendFileSync(process.env.GENIRO_PLUGIN_SAVE_FILE, JSON.stringify(kept) + '\\n');
`,
};

/** What a model reads about `save_plugin`. */
export function savePluginInstructions(answersAtOnce: boolean): string {
  return (
    'Make or change a Geniro Plugin — a block in the right panel of this app’s chats that runs a shell command in the chat’s folder and draws its JSON output; it is NOT a Claude Code, cursor or codex plugin, whose skills (plugin-authoring) and files (.claude-plugin, hooks) make nothing this app shows. ' +
    'Use it when the user asks for a block, panel or widget that shows something live, such as the last prod deploys or open incidents. ' +
    'First run the command yourself and check it prints JSON. `sample` is that JSON value itself, exactly what geniro.onData or "/data" will receive, and the card previews it: when the command prints {"deploys":[…]}, pass sample: {"deploys":[…]}. In a script that is JSON.parse((await sh.run(command)).stdout) or JSON.parse((await fs.read(path)).content), never the answer of sh.run or fs.read itself. ' +
    'Two ways to draw it. A plain list or a status: `view`, A2UI v1.0 basic-catalog components (show_ui’s vocabulary) with one of id "root", bound with {"@path": "/data/…"}; no input components, Modal, Image, Video or AudioPlayer, 100 rows of a list at most, and no plugin Button inside a List template. Pass name, command and view as fields. ' +
    'A chart, a filter, a button on each row or a look of its own: a page. Write a folder and pass it as `dir`: plugin.yaml (name, command, page: index.html, and the keys below) with the HTML, CSS, JS and pictures beside it. ' +
    'The page’s rules: draw in geniro.onData(({data, at, error, stale, presses}) => …), redrawing before it returns; geniro.theme() and var(--geniro-fg | muted | bg | surface | border | primary | success | warning | danger) follow the app; it is framed 336 px wide in the panel, as tall as its content, and wider in Open large, so it must reflow. ' +
    'Put handlers in the script file (onclick="…" is refused), bundle a library as one file of the folder (no script or stylesheet from an address, no import: one that names its file is refused, one with a computed address is not caught and only fails in the page, no fetch of a local file, no embedded site), at most 50 files, 2 MB each, 5 MB in all. ' +
    'Data, pictures and fonts may come from the hosts `sites` names (api.github.com, "*.example.com", quoted in YAML); one that refuses foreign pages (CORS) is fetched by the command instead. ' +
    'A press is <button data-press="rollback" data-item="3" data-input="reason">: the button of `buttons`, the row counted from 0, and the id of a text field. ' +
    '`buttons`: {id, command, confirm, env}. Data reaches a command ONLY as PLUGIN_* variables named in `env`: a JSON pointer into the data ("/latest/id"; on a page "/deploys/*/id" is the pressed row) or "input:<field id>", which needs confirm: true. Write them double-quoted ("$PLUGIN_ID"). Set confirm: true on every button that deploys, deletes, writes or costs money; the others run at once. ' +
    'A command runs its own files as "$GENIRO_PLUGIN_DIR/collect.mjs"; that folder is read-only, so caches go to $TMPDIR. ' +
    'When one figure says how things stand, give a `summary` {value, label, state, bars, text} of pointers into the command’s output: Geniro draws it in a line above the message box and, for a project in its folders, in the manager’s chat; the command then also runs there with the panel closed, so pick `refresh_minutes` by what it costs; `places: []` leaves it out of both. ' +
    '`folders` left out is this chat’s folder (the repository when it is a worktree), [] every folder. ' +
    'A plugin can also run by itself at set times, have a small model read MCP servers for it, keep data between runs and write items into the manager’s chat ("every weekday at 8:30 read Slack and tell me what to do today"): `dir` says how, with a whole example to start from. ' +
    'To change a plugin, call read_plugin, edit the copy it gives, and pass that folder as `dir` with its `slug` and `base`. ' +
    (answersAtOnce
      ? 'What passes is put on a card, and this call returns at once: END YOUR TURN, and the user’s Approve or Decline arrives as your next message. '
      : 'What passes is put on a card, and this call waits until the user presses Approve or Decline; nothing is saved without Approve. ') +
    'Change plugins ONLY through this tool — never write under Geniro’s plugins folder. To delete one, use delete_plugin. Not for a one-off answer: show_metrics or show_ui draw that in your reply.'
  );
}
