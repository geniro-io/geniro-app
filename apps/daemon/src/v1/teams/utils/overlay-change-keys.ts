import { parse } from 'yaml';
import { z } from 'zod';

import { TeamOverlaySchema } from '../teams.types';

/**
 * The keys an overlay item's `change` writes that a project's overlay does
 * not have, read off `TeamOverlaySchema` itself: a member id or a CLI is
 * held to what its record takes, and a dotted key (`members.reviewer.pool`)
 * reads as the path it spells. Empty for a change that is no YAML mapping, as
 * words are, and for one every key of which the overlay takes.
 */
export function unknownOverlayKeys(change: string): string[] {
  let parsed: unknown;
  try {
    parsed = parse(change);
  } catch {
    return [];
  }
  return unknownOverlayKeysOf(parsed);
}

/** The same for an overlay document already read, as `save_team_change` takes one. */
export function unknownOverlayKeysOf(overlay: unknown): string[] {
  return isMapping(overlay)
    ? unknownIn(TeamOverlaySchema, expanded(overlay), [])
    : [];
}

/**
 * What an overlay holds, in words, read off the schema: its own keys, and
 * for a record keyed by an id the keys of each entry
 * ("allMembers, instructionBlocks and members.<id> with settings, …").
 */
export function overlayKeysInWords(): string {
  const plain: string[] = [];
  const keyed: string[] = [];
  for (const [key, schema] of Object.entries(
    TeamOverlaySchema.shape as Record<string, z.ZodType>,
  )) {
    const inner = unwrapped(schema);
    const entry =
      inner instanceof z.ZodRecord
        ? unwrapped(inner.valueType as z.ZodType)
        : null;
    if (
      inner instanceof z.ZodRecord &&
      inner.keyType instanceof z.ZodString &&
      entry instanceof z.ZodObject
    ) {
      keyed.push(`${key}.<id> with ${listed(Object.keys(entry.shape))}`);
    } else {
      plain.push(key);
    }
  }
  return listed([...plain, ...keyed]);
}

/** The refusal for those keys; `subject` is what set them (an item's `change`, or a save's overlay). */
export function unknownOverlayKeysRefusal(
  subject: string,
  paths: readonly string[],
): string {
  return `${subject} sets ${paths.join(', ')}, which a project overlay does not hold, so it would change nothing — an overlay takes only ${overlayKeysInWords()}. Text added to a member's instructions in that project is members.<id>.extraInstructions.`;
}

function listed(words: readonly string[]): string {
  return words.length <= 1
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

function unknownIn(
  schema: z.ZodType,
  value: unknown,
  path: readonly string[],
): string[] {
  const inner = unwrapped(schema);
  if (inner instanceof z.ZodObject && isMapping(value)) {
    const shape = inner.shape as Record<string, z.ZodType>;
    return Object.entries(value).flatMap(([key, each]) =>
      key in shape
        ? unknownIn(shape[key]!, each, [...path, key])
        : [[...path, key].join('.')],
    );
  }
  if (inner instanceof z.ZodRecord && isMapping(value)) {
    return Object.entries(value).flatMap(([key, each]) =>
      (inner.keyType as z.ZodType).safeParse(key).success
        ? unknownIn(inner.valueType as z.ZodType, each, [...path, key])
        : [[...path, key].join('.')],
    );
  }
  if (inner instanceof z.ZodArray && Array.isArray(value)) {
    return value.flatMap((each, index) =>
      unknownIn(inner.element as z.ZodType, each, [...path, String(index)]),
    );
  }
  return [];
}

function unwrapped(schema: z.ZodType): z.ZodType {
  let inner = schema;
  while (
    inner instanceof z.ZodOptional ||
    inner instanceof z.ZodNullable ||
    inner instanceof z.ZodDefault
  ) {
    inner = inner.unwrap() as z.ZodType;
  }
  return inner;
}

function expanded(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, each] of Object.entries(value)) {
    const [head, ...rest] = key.split('.');
    const inner = isMapping(each) ? expanded(each) : each;
    const placed = rest.reduceRight<unknown>(
      (child, part) => ({ [part]: child }),
      inner,
    );
    out[head!] =
      isMapping(out[head!]) && isMapping(placed)
        ? merged(out[head!] as Record<string, unknown>, placed)
        : placed;
  }
  return out;
}

function merged(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...left };
  for (const [key, each] of Object.entries(right)) {
    out[key] =
      isMapping(out[key]) && isMapping(each) ? merged(out[key], each) : each;
  }
  return out;
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
