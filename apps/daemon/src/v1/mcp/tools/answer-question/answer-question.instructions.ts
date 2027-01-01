import {
  HOST_READ_COMMAND_CENTER_TOOL,
  HOST_TELL_THREADS_TOOL,
} from '../../../agents/chat.types';

/** What the manager reads about `answer_question`. */
export function answerQuestionInstructions(): string {
  return (
    `Answer a thread's open question with what the user just told you, as if they had pressed the card. ${HOST_READ_COMMAND_CENTER_TOOL} lists each open question with its \`request\` and its options in the thread's own words, which also say which one it recommends, if any. ` +
    "Pass every question's answer and, in user_words, the user's own words copied exactly: you never decide for them. An answer's `text` is such a quote too, never your own wording. " +
    'Geniro checks only that they wrote those words after the question was asked; what the words mean is yours to judge, in any language, and nothing stops a wrong answer after you. ' +
    'So ask them first with your own question tool, and send nothing yet, in two cases. ' +
    "One: the answer makes the thread do what cannot simply be taken back or what reaches other people or a shared place: merge, push to a shared branch, delete or drop, publish, release, deploy, send, pay, cancel. A merge counts even though it can be reverted, and a plain yes to the thread's question is not enough. " +
    'Two: you cannot tell what they answer: more than one question is open and their words ("yes", "ok", "the first one") name none of them, or they ask for the recommended option and the thread recommends none. ' +
    'Name the thread by its title and what will be done; once they answered your question, call this with that answer as user_words and do not ask again. Everything else you send at once. ' +
    'When one message of theirs names several threads, quote for each only the part that names it: from "blue for the header and CSV for the export", "blue for the header" for one and "CSV for the export" for the other. Never cut up words that name one thread or none: they answer one question at most. ' +
    'ASK_FIRST means the same words already answered another question: ask the same way. ' +
    `A permission, a secret and a card marked onlyUser are the user's alone. Never send an answer to a question with ${HOST_TELL_THREADS_TOOL}.`
  );
}
