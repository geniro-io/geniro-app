import {
  MONITOR_CONVERSATION_MAX,
  MONITOR_DESCRIPTION_MAX,
  MONITOR_RUN_MAX,
  MONITOR_TIMEOUT_DEFAULT_MS,
  MONITOR_TIMEOUT_MAX_MS,
} from '../../../agents/chat.types';
import { COMMAND_SHELL_TEXT } from '../../../agents/utils/command-shell';
import {
  MONITOR_BATCH_WINDOW_MS,
  MONITOR_EVENT_MAX_BYTES,
  MONITOR_EVENT_MAX_LINES,
  MONITOR_FLOOD_MAX_BYTES,
  MONITOR_FLOOD_MAX_LINES,
  MONITOR_FLOOD_WINDOW_MS,
  MONITOR_LINE_MAX_CHARS,
} from '../../../agents/utils/monitor-batcher';

/** What a model reads about `monitor`. */
export function monitorInstructions(): string {
  return (
    'Run a shell command in the background and be woken with what it prints, instead of waiting ' +
    'with sleep-and-poll loops. Use it to wait on something slow that reports as it goes — a CI ' +
    'run (`gh run watch <id> --exit-status`; not the checks or conflicts of a pull request or merge request this thread ' +
    'opened, which Geniro watches and sends you unless the user switched that off), a long build or test run, a log you follow until you ' +
    'stop it (`tail -f app.log | grep --line-buffered ERROR`), or one line you wait for, which ends ' +
    'by itself (`until grep -q DONE app.log; do sleep 5; done; grep DONE app.log`). A `tail -f` piped ' +
    'into a reader that stops early (`grep -m 1`, `grep -q`, `head`) is refused: `tail` notices only ' +
    'when it next writes, so the pipeline never ends once the file stops growing. Do not use it for ' +
    'a command that finishes in seconds (run that with your shell tool) or to keep a server running ' +
    '(start that detached). ' +
    'It also waits for a command you already started in the background: watch its process (`while kill -0 <pid> 2>/dev/null; do sleep 10; done; tail -5 <its log>`) rather than re-checking it yourself. ' +
    "It returns at once with the monitor's id (`m1`, `m2`, …); end your turn rather than wait. " +
    "When you are answering another agent's call, end your turn the same way: the call stays open while your monitors run, and you are continued inside it with their output. " +
    'What the command prints arrives as your next turn, after the current one, in a ' +
    '`<message from="<description> · monitor" monitor="m1">` block — the command\'s output, not ' +
    "the user's words. The last one says how it ended (`· exit code 0`, `· timed out`, `· stopped`); " +
    'until then the monitor is still running, however final its output looks, and each wake names the ' +
    'ones that are. When the user stops one, a later turn of yours says so, with what you had not read: do ' +
    'not start it again unless they ask. ' +
    `stdout and stderr are read together. Output is gathered for ${MONITOR_BATCH_WINDOW_MS} ms at a time; one ` +
    `message carries at most ${MONITOR_EVENT_MAX_LINES} lines or ${MONITOR_EVENT_MAX_BYTES / 1024} KiB (the rest is ` +
    `counted, not sent), and a line is cut at ${MONITOR_LINE_MAX_CHARS} characters. Output that arrives while you ` +
    'are working waits and is merged into one message. ' +
    `A command printing more than ${MONITOR_FLOOD_MAX_LINES} lines or ${MONITOR_FLOOD_MAX_BYTES / 1024} KiB within ` +
    `${MONITOR_FLOOD_WINDOW_MS / 1000} s is stopped as flooded: filter it with \`grep --line-buffered\` and start it again. ` +
    `It is stopped after \`timeout_ms\` (default ${MONITOR_TIMEOUT_DEFAULT_MS / 60_000} minutes, at most ` +
    `${MONITOR_TIMEOUT_MAX_MS / 3_600_000} hours), and that end wakes you too. Every wake re-reads your whole ` +
    'conversation, and after a quiet stretch the prompt cache has expired, so a wake that only says it timed out ' +
    'costs as much as a real turn. For a watcher that prints only when something happens (pull-request feedback, ' +
    'a deploy finishing), write the command to print nothing until then and give it a timeout as long as you are ' +
    'prepared to wait, rather than restarting a short one each time it times out quietly. ' +
    `You run at most ${MONITOR_CONVERSATION_MAX} monitors at once, and the whole thread, every conversation in it, at most ${MONITOR_RUN_MAX}. A command one of your monitors already runs ` +
    'is refused. A newer monitor does not end an older one: the answer names your others, so stop the one it ' +
    `replaces. It runs in this conversation's folder under ${COMMAND_SHELL_TEXT}. What \`~/.zshenv\` prints is not delivered. ` +
    'Stop one early with stop_monitor; ' +
    `list_monitors names the ones still running. \`description\` is ` +
    `how the user and you will tell its messages apart, e.g. "CI run 4812"; a longer one is cut to its first ${MONITOR_DESCRIPTION_MAX} characters.`
  );
}
