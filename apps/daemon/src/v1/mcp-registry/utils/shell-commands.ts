import type { Word } from './package-runners';

/** A word of a shell text, and where it stands there. */
export interface PlacedWord extends Word {
  start: number;
  end: number;
}

const SEPARATORS = new Set([';', '&', '|', '(', ')', '`', '\n']);
/** Words a command may follow in the same breath. */
const LEADING_WORDS = new Set([
  '!',
  '{',
  'do',
  'elif',
  'else',
  'if',
  'then',
  'until',
  'while',
]);

/**
 * The simple commands of a shell text, each as its words. Not a parser of the
 * shell: it reads quotes and separators, expands nothing, and gives up at a
 * quote left open.
 */
export function shellCommands(text: string): PlacedWord[][] {
  const commands: PlacedWord[][] = [];
  let words: PlacedWord[] = [];
  let at = 0;
  const endCommand = (): void => {
    while (LEADING_WORDS.has(words[0]?.raw ?? '')) {
      words.shift();
    }
    if (words.length > 0) {
      commands.push(words);
    }
    words = [];
  };
  while (at < text.length) {
    const char = text[at]!;
    if (SEPARATORS.has(char)) {
      endCommand();
      at += 1;
    } else if (/\s/.test(char)) {
      at += 1;
    } else if (char === '#') {
      const end = text.indexOf('\n', at);
      at = end < 0 ? text.length : end;
    } else {
      const word = wordAt(text, at);
      if (word === null) {
        break;
      }
      words.push(word);
      at = word.end;
    }
  }
  endCommand();
  return commands;
}

function wordAt(text: string, start: number): PlacedWord | null {
  let read = '';
  let quote = '';
  let expands = false;
  let at = start;
  for (; at < text.length; at += 1) {
    const char = text[at]!;
    if (char === '\\' && quote !== "'") {
      at += 1;
      const next = text[at] ?? '';
      const kept = quote === '"' && !['"', '\\', '$', '`', '\n'].includes(next);
      read += `${kept ? char : ''}${next === '\n' ? '' : next}`;
    } else if (char === '$' && text[at + 1] === '(' && quote !== "'") {
      const end = substitutionEnd(text, at + 1);
      if (end < 0) {
        return null;
      }
      expands = true;
      read += text.slice(at, end);
      at = end - 1;
    } else if (quote !== '') {
      expands ||= quote === '"' && (char === '$' || char === '`');
      if (char === quote) {
        quote = '';
      } else {
        read += char;
      }
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (/\s/.test(char) || SEPARATORS.has(char)) {
      break;
    } else {
      expands ||= char === '$';
      read += char;
    }
  }
  return quote === '' && at <= text.length
    ? { raw: text.slice(start, at), text: read, expands, start, end: at }
    : null;
}

/** Past the `)` that closes the `(` at `from`, or -1. */
function substitutionEnd(text: string, from: number): number {
  let depth = 0;
  let quote = '';
  for (let at = from; at < text.length; at += 1) {
    const char = text[at]!;
    if (char === '\\' && quote !== "'") {
      at += 1;
    } else if (quote !== '') {
      quote = char === quote ? '' : quote;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return at + 1;
      }
    }
  }
  return -1;
}
