const shop = 'Shop website';

const REVIEW = {
  project: shop,
  title: 'Check the product page on a phone',
  brief: 'Open a product page at phone width and list what does not fit.',
  saved_agent: 'Grace',
};

const EMAIL = {
  project: shop,
  title: 'Send the back-in-stock email',
  brief: 'Email the people who asked when a product is back in stock.',
};

const COPY = {
  project: shop,
  title: 'Rewrite the returns page',
  brief: 'Rewrite the returns page in plain words.',
  saved_agent: 'Ada',
};

/** What each "start … chat(s)" prompt of the stub asks `start_thread` for, in order. */
const START_CHATS = {
  startOneChat: [REVIEW],
  startTwoChats: [REVIEW, EMAIL],
  startThreeChats: [REVIEW, EMAIL, COPY],
};

const mergeQuestion = (question: string, recommended: string) => [
  {
    header: 'Merge',
    question,
    multiSelect: false,
    options: [
      { label: recommended, description: '' },
      { label: 'No, wait for me', description: '' },
    ],
  },
];

const MERGE_QUESTIONS = mergeQuestion(
  'Merge pull request #12 myself?',
  'Yes, merge once checks pass (Recommended)',
);
const DELETE_QUESTIONS = mergeQuestion(
  'Merge pull request #12 and delete the old orders table?',
  'Yes, merge and delete it (Recommended)',
);

const DUPLICATES_QUESTIONS = [
  {
    header: 'Repeats',
    question: 'What should I do with the check for repeats?',
    multiSelect: false,
    options: [
      {
        label: 'Leave it as it is (Recommended)',
        description:
          'It compares texts, not a list of words, and the agent decides.',
      },
      {
        label: 'Catch exact copies only',
        description: 'Retellings of one thought pile up as separate entries.',
      },
    ],
  },
];

const SHORT_REPLY =
  'An agent saves “This repository uses pnpm only”, and “Use pnpm, not npm” is there already. Geniro compares the two texts and tells the agent a similar entry exists. The agent decides.';

const LONG_REPLY = [
  SHORT_REPLY,
  'What each choice does:',
  '- **Leave it as it is.** Two entries that say one thing in other words are caught, so the list stays short. Once in a while it names two that only look alike, and the agent keeps both.',
  '- **Exact copies only.** Nothing is ever named by mistake, but “pnpm only” and “never npm” both stay, and each new chat reads both.',
  'An example from this week: of 41 saved entries the check named 6, and 5 of them were the same thought told again.',
].join('\n\n');

/**
 * Behaviours of the stub claude for a manager chat, spliced into
 * `WORKING_CLAUDE_STUB`: it asks for threads with `start_thread`, as many as the
 * message names, on every such message; it passes the user's permission on with
 * `tell_threads` to the handles it names; and a
 * thread asks permission to run a command, whether to merge, or a question it
 * puts again with its reply when the user asks something back. A message from
 * the manager's chat is acknowledged, then a report of other work is marked as
 * an answer, and only the turn after names its words as the answer to it.
 */
export const STAND_STUB_MANAGER = `const START_CHATS = ${JSON.stringify(START_CHATS)};
const askedChats = (message) => Object.keys(START_CHATS)
  .map((name) => [name, textOf(message).lastIndexOf(PROMPTS[name])])
  .filter((entry) => entry[1] !== -1)
  .sort((a, b) => b[1] - a[1])
  .map((entry) => entry[0])[0];
const startChatsTurn = (first) => {
  const server = geniroServer();
  const tools = ['Bash', geniroToolName(server, 'start_thread')];
  let chain = Promise.resolve();
  const ask = async (name) => {
    const calls = START_CHATS[name].map((input) => ({ name: 'start_thread', input: input }));
    const answers = await useGeniroTools(server, null, calls);
    const refused = answers.filter((text) => !text.startsWith('{'));
    say(refused.length > 0 ? refused.join('\\n') : 'Asked for ' + calls.length + (calls.length === 1 ? ' chat.' : ' chats.') + ' Press Start on the card.');
  };
  const play = (message) => {
    send(initLine(tools));
    if (message !== first) send(replayLine(message));
    const name = askedChats(message);
    if (name === undefined) { say('Got it — ' + textOf(message).slice(0, 40)); return; }
    chain = chain.then(() => ask(name));
  };
  play(first);
  return { exitsOnEof: true, onUser: play };
};
const MERGE_QUESTIONS = ${JSON.stringify(MERGE_QUESTIONS)};
const DELETE_QUESTIONS = ${JSON.stringify(DELETE_QUESTIONS)};
const passPermissionTurn = (first) => {
  const server = geniroServer();
  const pass = async (text) => {
    const words = text.trim();
    const ends = words.includes(PROMPTS.takePermissionBack);
    const permission = ends ? { end: true } : { give: true };
    const [answer] = await useGeniroTools(server, null, [{ name: 'tell_threads', input: { to: words.match(/\\bt\\d+\\b/g) || [], message: ends ? 'Ask the user again.' : 'Finish your work.', expect_reply: false, permission: permission } }]);
    say(answer.startsWith('{') ? 'Passed it on.' : answer);
  };
  const play = (message) => {
    send(initLine(['Bash', geniroToolName(server, 'tell_threads')]));
    if (message !== first) send(replayLine(message));
    const text = textOf(message).split('\\n\\n')[0];
    if (text.includes(PROMPTS.passPermission) || text.includes(PROMPTS.takePermissionBack)) void pass(text);
    else if (text.includes(PROMPTS.askToMerge)) void askToMerge(message);
    else say('Got it — ' + text.slice(0, 40));
  };
  play(first);
  return { exitsOnEof: true, onUser: play };
};
const askToMerge = (message) =>
  askCard(textOf(message).includes('--delete') ? DELETE_QUESTIONS : MERGE_QUESTIONS).then((picked) =>
    say(picked.startsWith('Yes') ? 'Merged pull request #12.' : 'Pull request #12 waits for you.'));
const askToMergeTurn = (first) => {
  const turn = holdingMessages(['AskUserQuestion']);
  send(initLine(['AskUserQuestion']));
  void askToMerge(first).then(turn.release);
  return turn;
};
const replyKeyOf = (message) => (/reply_to: "([0-9a-f]+)"/.exec(textOf(message)) || [])[1];
const answerLater = (message) => {
  const server = geniroServer();
  const turn = (after, text, mark) => setTimeout(async () => {
    send(initLine([geniroToolName(server, 'record_outcome')]));
    await useGeniroTools(server, null, [{ name: 'record_outcome', input: { answer: 'final', ...mark } }]);
    say(text, { kind: 'task-notification', producer: 'session-task' });
  }, after);
  send(replayLine(message));
  say('Got it, asking the tester.');
  turn(5000, 'The draft of the release notes is pushed.', {});
  turn(10000, 'It compares the two texts, not a list of words: “pnpm only” and “never npm” count as one.', { reply_to: replyKeyOf(message) });
};
const DUPLICATES_QUESTIONS = ${JSON.stringify(DUPLICATES_QUESTIONS)};
const askAgainTurn = (first) => {
  const server = geniroServer();
  const tools = [geniroToolName(server, 'ask_user_question')];
  const turn = holdingMessages(tools);
  const reply = textOf(first).includes('--long') ? ${JSON.stringify(LONG_REPLY)} : ${JSON.stringify(SHORT_REPLY)};
  const ask = async (extra, times = 0) => {
    const [text] = await useGeniroTools(server, null, [{ name: 'ask_user_question', input: { questions: DUPLICATES_QUESTIONS, ...extra } }]);
    const words = text.split('\\n')[0];
    if (text.includes('\`reply\`') && /[?]|explain/i.test(words)) return ask({ reply: times === 0 ? reply : 'Reply ' + (times + 1) + '. ' + reply }, times + 1);
    say('Decided. ' + words);
    turn.release();
  };
  send(initLine(tools));
  void ask({});
  return turn;
};
const permissionTurn = () => {
  const turn = holdingMessages(['Bash']);
  const requestId = newId('stand-permission');
  const toolUseId = newId('toolu');
  const input = { command: 'pnpm db:migrate --env staging', description: 'Run the migration on staging' };
  send(initLine(['Bash']));
  send(assistantLine([{ type: 'tool_use', id: toolUseId, name: 'Bash', input: input }], null, 'stand-stub', usage, 'tool_use'));
  cards.set(requestId, (response) => {
    cards.delete(requestId);
    send(toolResultLine(null, toolUseId, response && response.behavior === 'allow' ? 'Migrated.' : 'Denied.', false));
    say('The migration step is answered.');
    turn.release();
  });
  send({ type: 'control_request', request_id: requestId, request: { subtype: 'can_use_tool', tool_name: 'Bash', input: input, tool_use_id: toolUseId } });
  return turn;
};`;
