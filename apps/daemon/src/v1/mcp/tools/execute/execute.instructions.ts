import type { ScriptCapability } from '../../code-mode/script-capability';
import { SCRIPT_RESULT_FORMAT } from '../../code-mode/script-result';
import { SCRIPT_LIMITS } from '../../code-mode/script-sandbox';

/** "`a` and `b`", "`a`, `b` and `c`". */
function listed(names: readonly string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  return quoted.length <= 1
    ? (quoted[0] ?? '')
    : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1) ?? ''}`;
}

/**
 * What a model reads about `execute`: the contract, a paragraph per namespace
 * beside `geniro` it is offered, then one line per function it can call.
 */
export function executeInstructions(
  index: string,
  capabilities: readonly ScriptCapability[] = [],
): string {
  const globals = listed([
    'geniro',
    ...capabilities.map((capability) => capability.namespace),
    'console',
  ]);
  const reach =
    capabilities.length === 0
      ? 'no network, files, modules, process or timers'
      : 'no network, modules, process or timers, and files only through the functions below';
  return [
    `Run a script against Geniro's own API. Every Geniro tool is a function of the \`geniro\` object, called as \`await geniro.<name>(input)\` with the same input the tool takes. ${SCRIPT_RESULT_FORMAT} It throws a \`GeniroToolError\` (\`kind\`: \`tool\` or \`denied\`) when the tool refuses or the user denies it. Use one script for several calls — read, filter, act and summarise in code. A Geniro tool your list shows beside \`execute\` is also called directly for a single call.`,
    '',
    'Always pass `description`: one line, in plain words, saying what the script does and why. The user sees it as the title of the script on screen; without it they see only your code.',
    '',
    `\`code\` is the body of an async function: \`return\` the value you want back. \`console.log\` lines come back in \`logs\`. The script can reach nothing but ${globals}: ${reach}. Limits per script: ${SCRIPT_LIMITS.runMs / 1000} s of its own run time (time a call waits on a person or an agent does not count), ${SCRIPT_LIMITS.memoryBytes / (1024 * 1024)} MB of memory, ${SCRIPT_LIMITS.maxCalls} calls.`,
    '',
    "Each call keeps its tool's rules: a call that needs the user's approval puts the same card on screen and waits for it inside the script. When a call waits longer than this agent's tool call may last, `execute` answers with `error.kind: 'waiting'`: end your turn; the call's result arrives as your next message, and you redo the rest of the script then.",
    '',
    ...capabilities.flatMap((capability) => [capability.instructions, '']),
    "The answer is JSON: `{result, logs, calls, error?: {kind, message, line?}, waiting?, described?}`, where `described` lists the functions whose descriptions the script read. `geniro.describe(name)` returns one function's full input type and usage rules — read it before calling a function whose input you are not sure of.",
    '',
    'Functions:',
    index,
  ].join('\n');
}
