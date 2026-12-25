export interface SentWords {
  /** What the agent is given. */
  text: string;
  /** What the user's row keeps, when that is not `text`. */
  storedText?: string;
}

/**
 * A card's answer as the agent is given it. One that opens with `/` goes behind
 * a line of prose, or Geniro or the CLI would run it as a command.
 */
export function literalAnswer(answer: string): SentWords {
  return answer.trimStart().startsWith('/')
    ? { text: `The user responded: ${answer}`, storedText: answer }
    : { text: answer };
}

/** Kept on the user's row, so a Retry or a Resend of it is worded the same way. */
export function literalMark({ text, storedText }: SentWords): {
  literal?: true;
} {
  return storedText !== undefined &&
    storedText !== text &&
    literalAnswer(storedText).text === text
    ? { literal: true }
    : {};
}
