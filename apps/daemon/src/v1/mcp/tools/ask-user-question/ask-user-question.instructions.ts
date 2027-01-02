/** What a model reads about `ask_user_question`. */
export function askUserQuestionInstructions(answeringACall: boolean): string {
  return (
    'Ask the USER a multiple-choice question and WAIT for their answer. ' +
    'Use it whenever you put a question to the user, EVERY question: a choice between options, a confirmation before a step ("commit and open a PR?"), a clarification of the task, a decision only they can make — instead of asking in your reply text: a question in text does not mark the thread as waiting on them and gives them no card to answer on. ' +
    'Put all the questions you have into ONE call: one question per decision (two decisions are two questions, never one question mixing their options), each with 2–4 options and your recommended one first. Do not repeat the questions or options in your reply text — the card shows them. ' +
    'Do NOT use it for questions you can answer yourself from the code or your instructions, and never to check in on something already decided. ' +
    'A screenshot or picture the question rests on goes into the question text as `![caption](/full/path/to/shot.png)`, never as a bare path: written that way the card shows the picture itself. ' +
    (answeringACall
      ? 'You are answering a call, so the question goes to the agent that called you, which answers it or puts it to the user; ' +
        'the pages you pass in artifacts go with the question, so it can show them to the user. '
      : '') +
    'No page is ever attached to the card for you: when the answer depends on a page you published with show_artifact, pass its ' +
    'artifact_id in artifacts (at most three; an id this thread never published refuses the call) and the card shows exactly those ' +
    "pages beside the question; otherwise pass none. A question whose words name one of your pages, by its title or id, must pass it, or the call is refused. A question tool of your CLI's own carries no page, so a question about one " +
    'goes through this tool; one naming a page is refused there. ' +
    'The answer comes back as text; when it cannot be put to them the result says so and you continue in your reply instead. ' +
    'If the call times out, the card is STILL on screen and the person may still be answering it: call this tool again with the ' +
    'IDENTICAL title and questions to keep waiting — that re-attaches to the same card and returns their answer as soon as it ' +
    'arrives, including one given while you were not waiting. Changing a word raises a second card and asks them twice. ' +
    'Once a call has had the answer, the same words asked again in that turn raise no card and are not answered: the call fails with ALREADY_ANSWERED and quotes the old answer as history, so go on from it only if you lost it. ' +
    'When the user answers by asking you something ("what is that?", "explain it simpler"), the question is still open: call this tool again with the questions and options word for word as before and your whole answer to them in reply, not in the question. The card comes back with what they asked, your answer and the options; do not explain it in your reply text instead, which they may never see. ' +
    'For a new decision, say in the question what changed. A new message from the user or Stop clears this, and a question with pages or a picture is always asked.'
  );
}
