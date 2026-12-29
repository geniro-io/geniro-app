/** What a model reads about `answer_agent`. */
export function answerAgentInstructions(): string {
  return (
    'Answer a parked question one of YOUR callees raised (a {"status":"question"} envelope carrying its call_id). ' +
    'Answer from your own role/context only when confident; when unsure, ask the user through your own question mechanism first and relay their answer verbatim. ' +
    'When the envelope lists "artifacts", ask through ask_user_question and pass their artifact_id values in its artifacts, so the user sees those pages on the card. ' +
    "After answering, go on or end your turn: the callee's final result comes to you when it finishes; await_agent(call_id) waits for it inside this turn. Answer as soon as you can. If you need something else first, a review or a check, start it and end your turn: the question waits while a call or a monitor of yours will still start you again. Once nothing will, end your turn without an answer and what the callee asked about is not allowed: it is told so, or stopped where its CLI cannot be told."
  );
}
