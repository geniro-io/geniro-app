import { redactSecrets } from '../../diagnostics/utils/redact';

export type TextMask = (text: string) => string;

const MASK = '‹MCP server secret redacted›';
const MAX_DEPTH = 6;
/** Shorter than this a secret is matched as a word of its own, or a one-letter key would blank every text. */
const WHOLE_WORD_BELOW = 8;

/**
 * Takes a connection's own secrets out of a text, whatever their length, and
 * every registered one after them. One pass over the text, so a short secret
 * never matches inside the mask itself.
 */
export function maskOf(values: readonly (string | undefined)[]): TextMask {
  const forms = new Set(
    values.flatMap((value) => {
      const whole = value?.trim() ?? '';
      // A server may repeat the key without its scheme.
      const bare = /^\w+ (.+)$/.exec(whole)?.[1] ?? whole;
      return [whole, bare].flatMap((text) => [
        text,
        JSON.stringify(text).slice(1, -1),
        encodeURIComponent(text),
      ]);
    }),
  );
  forms.delete('');
  if (forms.size === 0) {
    return redactSecrets;
  }
  const pattern = new RegExp(
    [...forms]
      .sort((a, b) => b.length - a.length)
      .map((form) => {
        const literal = form.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
        return form.length < WHOLE_WORD_BELOW
          ? `(?<![A-Za-z0-9])${literal}(?![A-Za-z0-9])`
          : literal;
      })
      .join('|'),
    'g',
  );
  return (text) => redactSecrets(text.replace(pattern, MASK));
}

/**
 * Masks every text an error or an answer carries, in place: its class, codes
 * and causes are what the callers tell failures apart by.
 */
export function maskIn(value: unknown, mask: TextMask, depth = 0): void {
  if (
    depth > MAX_DEPTH ||
    typeof value !== 'object' ||
    value === null ||
    !(value instanceof Error || Array.isArray(value) || isPlain(value))
  ) {
    return;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    const held: unknown = Reflect.get(value, key);
    if (typeof held !== 'string') {
      maskIn(held, mask, depth + 1);
      continue;
    }
    const masked = mask(held);
    if (masked !== held) {
      Reflect.defineProperty(value, key, {
        value: masked,
        writable: true,
        configurable: true,
        enumerable: Object.prototype.propertyIsEnumerable.call(value, key),
      });
    }
  }
}

function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
