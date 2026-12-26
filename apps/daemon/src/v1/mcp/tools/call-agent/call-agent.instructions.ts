import {
  ANSWERING_A_CALL,
  ANSWERING_WITH_CALLS_OUT,
  CALL_RESULT_ACTIONS,
  CALL_RESULT_PAGES,
} from '../../../teams/utils/callee-text';

/**
 * What a model reads about `call_agent`.
 *
 * It names no agent: a listing is read once, and who there is changes under it.
 * `answeringACall` is true when the asker is itself a callee, answering a call.
 */
export function callAgentInstructions(answeringACall: boolean): string {
  return (
    'Hand a task to another agent and get its result envelope: a member your "May call" list names, or one of the user\'s saved agents, which list_agents names with what each one does. Use it when the user names an agent, or when an agent\'s role fits a part of the work better than you do. An agent waiting on your own answer cannot be called. ' +
    '{"status":"pending"} whose note says the agent starts when this turn ends is not a failure either: end your turn, and you are started again with its result. An error is final for this call and says what to do: UNKNOWN_AGENT, NOT_CALLABLE, ASK_THE_LEAD, DECLINED, PLAN_MODE, CALLS_PAUSED, CALLS_SPENT, NEEDS_PERSON. ' +
    'Choose by what each agent says it does; when none of them fits the task, do it yourself or ask the user rather than forcing it on the closest one. ' +
    'PREFER mode "async" for any task that is not a quick lookup: a sync call blocks you for the whole of the callee\'s work, and you are the one the user and your other callees are waiting on. ' +
    "After an async call you do NOT wait for it: carry on with other work, launch more calls in parallel, or END YOUR TURN — when a callee finishes or asks you a question after your turn has ended, you are started again with a message that carries the call's result or its question. A result that came whole in that message is collected: do not call await_agent for it. " +
    // A callee reads "end your turn" as leave-with-what-you-have;
    // for it, the turn ending is not the call ending.
    (answeringACall ? `${ANSWERING_A_CALL} ${ANSWERING_WITH_CALLS_OUT} ` : '') +
    'Use sync only when you cannot take your next step without the answer and expect it quickly. ' +
    'A sync call that outlasts one tool call\'s window answers {"status":"pending"} with its call_id — not a failure: the call carries on, and you collect it with await_agent. {"status":"stalled"} means the callee has produced nothing for a long time: its note says how to go on. ' +
    'An envelope of {"status":"question",...} means the callee PAUSED to ask you something: answer it with answer_agent ' +
    'only when your role/context makes you confident; otherwise ask the user yourself and relay their answer. ' +
    'A question envelope\'s "artifacts" names the pages it is about: when you ask the user, pass their artifact_id values in ask_user_question\'s artifacts so the card shows them. ' +
    "After answering, go on or end your turn: the final result comes to you like any async call's. " +
    'Check the envelope\'s call_id: a question from ANOTHER of your calls can arrive here too, and then "still_running" names this call, which you collect later with await_agent. ' +
    `${CALL_RESULT_PAGES} ` +
    `${CALL_RESULT_ACTIONS} ` +
    'An agent listed with an "agent pool" runs on numbered configurations (CLI, model, account) in priority order: a new conversation uses member 1 first, skipping members with a recent usage limit or lapsed sign-in while they recover. If a member hits a usage limit, is signed out, or fails before doing any work, the call falls back to the next member in priority order — the envelope\'s "member" says which ran it and "pool_skipped" which failed. ' +
    "To have the callee work inside one project of a folder that holds several, pass `folder` — a subfolder of this chat's folder; a thread keeps the folder it started in. " +
    'Omit member unless the user requests a specific pool member, CLI, model, or account; then pass its member number: the call starts there — even when that member is only signed out, since the user may have signed in again — still falls back the same way when it fails or is at a usage limit, and returns to it once it is available again. When another member runs it, the envelope\'s "preferred_member_note" says why — tell the user.'
  );
}
