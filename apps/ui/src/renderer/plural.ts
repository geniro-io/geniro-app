import { formatCount } from './stats/stats-format';

/** A count with its noun agreeing, its digits grouped: "1 chat", "1,204 chats". */
export function plural(
  count: number,
  one: string,
  many: string = `${one}s`,
): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}
