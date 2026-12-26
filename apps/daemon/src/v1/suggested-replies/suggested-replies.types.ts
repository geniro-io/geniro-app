/** What a model's guess came to; `chance` is its own number, null when it gave none. */
export type SuggestedReplyReading =
  | { status: 'ready'; text: string; chance: number }
  | { status: 'none'; reason: 'low_chance' | 'nothing'; chance: number | null };
