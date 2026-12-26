import {
  HOST_READ_COMMAND_CENTER_TOOL,
  HOST_TELL_THREADS_TOOL,
} from '../../../agents/chat.types';

/** What the manager reads about `answer_question`. */
export function answerQuestionInstructions(): string {
  return (
    `Answer a thread's open question with what the user just told you, as if they had pressed the card. ${HOST_READ_COMMAND_CENTER_TOOL} lists each open question with its \`request\`, its options and which one is recommended. ` +
    "Pass every question's answer and, in user_words, the user's own words copied exactly: you never decide for them. " +
    'When their words fit more than one open question, or they ask for the recommended option and none is marked, ask them back and name the choices. ' +
    'ASK_FIRST means the user confirms first: ask them with your own question tool, naming the thread by its title and what will be done, then call this again with their answer as user_words. ' +
    `A permission, a secret and a card marked onlyUser are the user's alone. Never send an answer to a question with ${HOST_TELL_THREADS_TOOL}.`
  );
}
