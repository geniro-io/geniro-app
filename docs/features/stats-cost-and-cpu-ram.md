# 📊 Stats, cost and CPU & RAM

**Stats page.** Pick a period: today, 7, 30 or 90 days, or all time. Four leading figures — spend, agent time, threads and pull requests — each with a small daily line; press one and the chart below draws it per day, or as a running total, or as a table. One line holds the rest: cost per turn, turns, lines added and removed, and the average thread. **Where it went** ranks spend, tokens, turns and time by agent, model, project, team or thread in one table. Then tokens in and out, cache reads and writes, thinking and cache hit rate (counting cache writes, with the share written beside it), the share of threads that recorded goals, how many goals were achieved, how threads ended, and every tool and MCP server the agents called, with its calls, errors and total time. Prices come from the public [models.dev](https://models.dev) catalog, refreshed every hour. A model without a price shows a dash, never a made-up `$0`. The usage ledger survives deleted chats.

**What a thread has cost.** The thread's header, its agents' cards and the context readout show one running total: every finished turn plus what the running ones have spent so far. It only grows: a turn you stopped, a crash, an app update or a price change does not take back what was already counted, and a turn Geniro's own restart cut off shows as **Interrupted** with what it spent. Stats counts a turn once it ends, so a thread at rest reads the same there. A figure with ≈ includes turns Geniro priced itself from the public catalog.

**Model prices.** A model's list price per million tokens — input, then output — shows in every model picker, on each agent's card and pool slot in the inspector's Agents tab, in the context readout (beside the model, or with the plan limits when the reading names no model), in the hover text of each model in **Stats → Where it went**, and in **Where the run went → By model**. Hover a price, or a picker row, for the cache read and write rates and any long-context rates. cursor-agent's models show their maker's price; Cursor's own models (Composer, Auto), local Ollama models and a model the catalog does not list show none.

**Where the run went.** Opens as a sequence diagram of the run: a column per agent with its turns, time running down, a numbered arrow for every call and a dashed one back for each answer its caller waited on, calls made at once framed together and long idle stretches cut short. **Lanes** switches to the waterfall of every agent's turns on one clock, with its call links, sideways scroll and zoom. Both have the critical path, cost tables and "open in chat" on any span.

**Agent slots.** The same title-bar panel opens on your agent slots. Each project running on autopilot shows its slots ("Runs at once"): a busy slot names the thread holding it, its card and who works it and for how long, and opens that chat; a free slot says so. Below them, one line counts the cards **waiting for a slot**; the cards that cannot start are neither counted nor listed there (the autopilot tag on the board's intake column lists them). Projects with autopilot off show what was started by hand, with no limit. **Kept agents** counts the agent processes Geniro keeps between turns against Settings → Agents, thread by thread, working or idle and when an idle one closes; nothing waits for that limit. A dot on the glyph shows while cards wait for a slot: blue while they wait, amber while a paused autopilot holds them.

**CPU & RAM.** A meter in the title bar splits the app's memory or CPU across your threads, Geniro itself, and anything a deleted thread left running. Open a thread to see every process each agent started, with its CPU and memory, and **Stop** or **Stop all** the strays. Readings are taken only while you are looking. An agent's shell refuses a `kill` aimed at PID 1, at every process you own (`-1`), at its own process group (`0`) or at more than 60 processes at once, and refuses `pkill` and `killall`, which pick processes by name, so one wrong cleanup command cannot close every app on your Mac or another thread's work.

**Memory and disk warnings.** While agents are running, Geniro checks every 30 seconds whether one thread's processes have passed 8 GB or have grown by 1 GB a minute for about three minutes running, whether macOS reports critical memory pressure, and whether the disk is down to 10 GB free. A one-off jump, such as a code index a tool loads when an agent opens a project, does not count as growth. A thread whose growth warning has cleared, or that you put away, stays quiet for 30 minutes. It tells you with a system notification and one line under the title bar. A memory warning names the thread, the agent and the command, with **Open processes** and, when Geniro may stop that command, **Stop command**; a disk warning shows how much space is left and the line it warns below, with **Open Storage** on the Mac. Several warnings stay one line with an **N more** chip that lists each one with its own buttons, and a lost connection to the local engine always takes the line first. It never stops anything on its own, and with no agents running it reads nothing. Settings → General → Notifications switches both off; the thresholds still live in `settings.json` under `resourceAlerts`.

**Context and limits.** A context ring shows how full each agent's window is, with the model's price beside its name. The ring, the figure on an agent's card and the readout the ring opens state the same count against the same window, the model's; when the agent's own, newer count differs, the readout adds it beside, marked "now" (or "then" when it is the last reading of an agent whose process has closed), and when the ring is only an estimate the readout says so beside its count. Auto-compaction kicks in at a percentage you choose, which the readout names, and plan limits sit one click away.

<table>
<tr>
<td width="50%"><img src="../screenshots/stats.png" alt="The Stats page: spend, agent time, threads and pull requests, cost per turn and turns, a per-day chart, where it went by agent, model, project, team and thread, and tokens and cache"></td>
<td width="50%"><img src="../screenshots/run-waterfall.png" alt="Where the run went: a waterfall of each agent's turns on one clock with their cost, and a breakdown of the tools the run used"></td>
</tr>
</table>

<table>
<tr>
<td width="38%" valign="top"><img src="../screenshots/app-usage.png" alt="The title-bar usage meter: 10 processes using 1.21 GB, the agent slots of each project, three kept agents, and memory split across three threads, each with its CPU and memory"></td>
<td width="62%" valign="top"><img src="../screenshots/processes.png" alt="One thread's processes: the claude agent, its two MCP servers, and a detached node dev server with Stop and Stop all"></td>
</tr>
<tr>
<td align="center"><b>Usage, split by thread</b></td>
<td align="center"><b>One thread's processes</b></td>
</tr>
</table>
