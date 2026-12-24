import {
  HOST_CHECK_LESSONS_TOOL,
  HOST_LESSONS_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
} from '../../../agents/chat.types';
import {
  type AnswerLane,
  answerLaneNote,
} from '../../../agents/utils/answer-lane';
import {
  quotedList,
  type ScriptCapability,
  type ScriptCapabilityCaller,
} from '../../code-mode/script-capability';
import { SCRIPT_RESULT_FORMAT } from '../../code-mode/script-result';
import { SCRIPT_LIMITS } from '../../code-mode/script-sandbox';

/** Claude Code cuts an MCP tool's description after this many characters. */
export const EXECUTE_INDEX_BUDGET_CHARS = 4096;

/** The one statement that a script calls every Geniro function by its namespace, which the index lines leave out. */
export const GENIRO_PREFIX_RULE =
  'A Geniro function is listed without its `geniro.` prefix, but a script must write it — `await geniro.<name>(input)`; a bare `<name>(input)` is not defined';

/** Read off the functions the asker is offered, by name, never by a substring of the index. */
export function answerLaneOfListing(
  functions: ReadonlyMap<string, unknown>,
  answeringACall: boolean,
): AnswerLane {
  if (answeringACall) {
    return 'call';
  }
  if (functions.has(HOST_RECORD_OUTCOME_TOOL)) {
    return 'user';
  }
  if (functions.has(HOST_LESSONS_TOOL)) {
    return 'lessons';
  }
  return functions.has(HOST_CHECK_LESSONS_TOOL) ? 'lessons_check' : 'none';
}

function answerMarking(lane: AnswerLane): string {
  if (lane === 'none') {
    return '';
  }
  return lane === 'user'
    ? ` Last call before answering the user: \`geniro.${HOST_RECORD_OUTCOME_TOOL}({answer: "final"})\`.`
    : ` ${answerLaneNote(lane)}`;
}

/**
 * What a model reads about `execute`: one line per function it can call
 * first, so the whole index lies inside `EXECUTE_INDEX_BUDGET_CHARS`, then
 * the contract and a paragraph per namespace beside `geniro` it is offered.
 */
export function executeInstructions(
  index: string,
  capabilities: readonly ScriptCapability[],
  caller: ScriptCapabilityCaller | undefined,
  lane: AnswerLane,
): string {
  const globals = quotedList([
    'geniro',
    ...capabilities.map((capability) => capability.namespace),
    'console',
    'sleep',
  ]);
  const reach =
    capabilities.length === 0
      ? 'no network, files, modules, process or other timers'
      : 'no network, modules, process or other timers, and files only through the functions above';
  const describers = [
    'geniro',
    ...capabilities
      .filter((capability) => !capability.functions.has('describe'))
      .map((capability) => capability.namespace),
  ];
  const describe =
    describers.length === 1
      ? '`await geniro.describe(name)` gives full input and rules'
      : `an awaited \`describe(name)\` on ${quotedList(describers)} gives full input and rules`;
  const marking = answerMarking(lane);
  return [
    `Run a script against Geniro's API.${marking} Functions and the keys they need. ${GENIRO_PREFIX_RULE} (${describe}):`,
    index,
    '',
    `Every Geniro tool is a function of the \`geniro\` object, called as \`await geniro.<name>(input)\` with the same input the tool takes. ${SCRIPT_RESULT_FORMAT} It throws a \`GeniroToolError\` (\`kind\`: \`tool\` or \`denied\`) when the tool refuses or the user denies it. Use one script for several calls — read, filter, act and summarise in code. Put every Geniro call of one step into ONE script, with \`Promise.all\` for calls that do not wait on each other, rather than several \`execute\` calls at once; and find a thing with a tool's search rather than reading a whole list page by page. A Geniro tool your list shows beside \`execute\` is also called directly for a single call. Unsure of a call's input? Read its \`describe\` first.`,
    '',
    'Always pass `description`: one line, in plain words, saying what the script does and why. The user sees it as the title of the script on screen; without it they see only your code.',
    '',
    `\`code\` is the body of an async function: \`return\` the value you want back. \`console.log\` lines come back in \`logs\`, equal ones in a row once with their count. \`await sleep(ms)\` pauses the script, at most ${SCRIPT_LIMITS.sleepMs / 1000} s a call and ${SCRIPT_LIMITS.sleepTotalMs / 1000} s a script. The script can reach nothing but ${globals}: ${reach}. Limits per script: ${SCRIPT_LIMITS.runMs / 1000} s of its own run time (a pause, and the time a call waits on a person or an agent, do not count), ${SCRIPT_LIMITS.memoryBytes / (1024 * 1024)} MB of memory, ${SCRIPT_LIMITS.maxCalls} calls.`,
    '',
    "Each call keeps its tool's rules: a call that needs the user's approval puts the same card on screen and waits for it inside the script. When a call waits longer than this agent's tool call may last, `execute` answers with `error.kind: 'waiting'`: the call goes on by itself, so do not make it again; go on with work that does not need its result, and its `error.message` says how the result reaches you, and lists any call that was not sent, which is yours to make again. Redo the rest of the script once it has.",
    '',
    ...capabilities.flatMap((capability) => [
      capability.instructions(caller),
      '',
    ]),
    'The answer is JSON: `{result, logs, calls, error?: {kind, message, line?}, waiting?, described?}`, where `described` lists the functions whose descriptions the script read.',
  ].join('\n');
}
