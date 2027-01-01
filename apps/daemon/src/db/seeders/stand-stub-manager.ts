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

/**
 * Behaviours of the stub claude for a manager chat, spliced into
 * `WORKING_CLAUDE_STUB`: it asks for threads with `start_thread`, as many as the
 * message names, on every such message; and it asks permission to run a command.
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
