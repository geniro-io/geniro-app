import { HOST_RECORD_OUTCOME_TOOL } from '../../../agents/chat.types';
import {
  quotedList,
  type ScriptCapability,
  type ScriptCapabilityCaller,
} from '../../code-mode/script-capability';
import { SCRIPT_RESULT_FORMAT } from '../../code-mode/script-result';
import { SCRIPT_LIMITS } from '../../code-mode/script-sandbox';

/** Claude Code cuts an MCP tool's description after this many characters. */
export const EXECUTE_INDEX_BUDGET_CHARS = 4096;

/**
 * What a model reads about `execute`: one line per function it can call
 * first, so the whole index lies inside `EXECUTE_INDEX_BUDGET_CHARS`, then
 * the contract and a paragraph per namespace beside `geniro` it is offered.
 */
export function executeInstructions(
  index: string,
  capabilities: readonly ScriptCapability[] = [],
  caller?: ScriptCapabilityCaller,
): string {
  const globals = quotedList([
    'geniro',
    ...capabilities.map((capability) => capability.namespace),
    'console',
  ]);
  const reach =
    capabilities.length === 0
      ? 'no network, files, modules, process or timers'
      : 'no network, modules, process or timers, and files only through the functions above';
  const describers = [
    'geniro',
    ...capabilities
      .filter((capability) => !capability.functions.has('describe'))
      .map((capability) => capability.namespace),
  ];
  const describe =
    describers.length === 1
      ? "`geniro.describe(name)` returns one's full input type and rules"
      : `\`<namespace>.describe(name)\` returns one's full input type and rules, for ${quotedList(describers)}`;
  const marking = index.includes(HOST_RECORD_OUTCOME_TOOL)
    ? ` Before a message that answers the user, the last call is \`geniro.${HOST_RECORD_OUTCOME_TOOL}({answer: "final"})\`, which marks it as their answer.`
    : '';
  return [
    `Run a script against Geniro's own API.${marking} Its functions, with the keys their input needs (${describe}; read it when unsure of a call):`,
    index,
    '',
    `Every Geniro tool is a function of the \`geniro\` object, called as \`await geniro.<name>(input)\` with the same input the tool takes. ${SCRIPT_RESULT_FORMAT} It throws a \`GeniroToolError\` (\`kind\`: \`tool\` or \`denied\`) when the tool refuses or the user denies it. Use one script for several calls — read, filter, act and summarise in code. Put every Geniro call of one step into ONE script, with \`Promise.all\` for calls that do not wait on each other, rather than several \`execute\` calls at once; and find a thing with a tool's search rather than reading a whole list page by page. A Geniro tool your list shows beside \`execute\` is also called directly for a single call.`,
    '',
    'Always pass `description`: one line, in plain words, saying what the script does and why. The user sees it as the title of the script on screen; without it they see only your code.',
    '',
    `\`code\` is the body of an async function: \`return\` the value you want back. \`console.log\` lines come back in \`logs\`. The script can reach nothing but ${globals}: ${reach}. Limits per script: ${SCRIPT_LIMITS.runMs / 1000} s of its own run time (time a call waits on a person or an agent does not count), ${SCRIPT_LIMITS.memoryBytes / (1024 * 1024)} MB of memory, ${SCRIPT_LIMITS.maxCalls} calls.`,
    '',
    "Each call keeps its tool's rules: a call that needs the user's approval puts the same card on screen and waits for it inside the script. When a call waits longer than this agent's tool call may last, `execute` answers with `error.kind: 'waiting'`: end your turn; the call's result arrives as your next message, and you redo the rest of the script then.",
    '',
    ...capabilities.flatMap((capability) => [
      capability.instructions(caller),
      '',
    ]),
    'The answer is JSON: `{result, logs, calls, error?: {kind, message, line?}, waiting?, described?}`, where `described` lists the functions whose descriptions the script read.',
  ].join('\n');
}
