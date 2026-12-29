import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  AnswerExternalSchema,
  ExternalAnsweredSchema,
  ExternalChatPageSchema,
  ExternalChatReadingSchema,
  ExternalChatSchema,
  ExternalErrorSchema,
  ExternalSentSchema,
  ExternalStateSchema,
  ExternalStoppedSchema,
  FollowExternalChatQuerySchema,
  ListExternalChatsQuerySchema,
  ReadExternalChatQuerySchema,
  SendExternalMessageSchema,
  StartChatSchema,
} from './external-api.types';

type Node = Record<string, any>;

const PROMISE = JSON.parse(
  readFileSync(
    resolve(
      import.meta.dirname,
      '../../../../../packages/client/openapi.json',
    ),
    'utf8',
  ),
) as Node;

/** What the daemon takes and answers for each promised operation. */
const OPERATIONS: Record<
  string,
  { query?: z.ZodType; body?: z.ZodType; answer?: z.ZodType }
> = {
  startChat: { body: StartChatSchema, answer: ExternalChatSchema },
  listChats: {
    query: ListExternalChatsQuerySchema,
    answer: ExternalChatPageSchema,
  },
  readChat: {
    query: ReadExternalChatQuerySchema,
    answer: ExternalChatReadingSchema,
  },
  followChat: { query: FollowExternalChatQuerySchema },
  sendMessage: { body: SendExternalMessageSchema, answer: ExternalSentSchema },
  answerQuestion: {
    body: AnswerExternalSchema,
    answer: ExternalAnsweredSchema,
  },
  stopChat: { answer: ExternalStoppedSchema },
};

const at = (root: Node, ref: string): Node =>
  ref
    .slice(2)
    .split('/')
    .reduce<Node>((node, name) => node[name] as Node, root);

/** A schema as plain data: references followed, "or null" written one way. */
function plain(root: Node, node: Node): Node {
  if (node.$ref !== undefined) {
    return plain(root, at(root, node.$ref as string));
  }
  const alternatives = (node.anyOf ?? node.oneOf) as Node[] | undefined;
  const some = alternatives?.filter(({ type }) => type !== 'null') ?? [];
  if (alternatives !== undefined && some.length < alternatives.length) {
    const only = plain(root, some[0]!);
    return { ...only, type: [only.type, 'null'].flat() };
  }
  return node;
}

/**
 * What of `promised` is gone from `actual` or means something else there.
 * An answer may say more than it promises, a request may not ask for more.
 */
function broken(
  promised: Node,
  actual: Node,
  request: boolean,
  path = '',
): string[] {
  const kept = plain(PROMISE, promised);
  const now = plain(actual.root as Node, actual.node as Node);
  const inside = (node: Node): Node => ({ root: actual.root as Node, node });
  const problems = [
    'type',
    'format',
    'const',
    'enum',
    'minimum',
    'maximum',
    'minLength',
    'maxLength',
    'default',
  ].flatMap((word) =>
    kept[word] === undefined ||
    JSON.stringify(kept[word]) === JSON.stringify(now[word])
      ? []
      : [`${path}: ${word}`],
  );
  const required = (node: Node): string[] => (node.required ?? []) as string[];
  const [needs, has] = request
    ? [required(now), required(kept)]
    : [required(kept), required(now)];
  problems.push(
    ...needs
      .filter((name) => !has.includes(name))
      .map((name) => `${path}/${name}: required`),
  );
  for (const [name, property] of Object.entries(
    (kept.properties ?? {}) as Node,
  )) {
    const there = (now.properties as Node | undefined)?.[name] as
      Node | undefined;
    problems.push(
      ...(there === undefined
        ? [`${path}/${name}: gone`]
        : broken(property as Node, inside(there), request, `${path}/${name}`)),
    );
  }
  if (kept.items !== undefined) {
    problems.push(
      ...broken(
        kept.items as Node,
        inside(now.items as Node),
        request,
        `${path}[]`,
      ),
    );
  }
  ((kept.allOf ?? []) as Node[]).forEach((part, index) =>
    problems.push(
      ...broken(part, inside((now.allOf as Node[])[index]!), request, path),
    ),
  );
  for (const variant of (kept.oneOf ?? []) as Node[]) {
    const name = variant.properties.event.const as string;
    const there = (now.oneOf as Node[]).find(
      ({ properties }) => properties.event.const === name,
    );
    problems.push(
      ...(there === undefined
        ? [`${path}/${name}: gone`]
        : broken(variant, inside(there), request, `${path}/${name}`)),
    );
  }
  return problems;
}

const actualOf = (schema: z.ZodType, io: 'input' | 'output'): Node => {
  const root = z.toJSONSchema(schema, { io }) as Node;
  return { root, node: root };
};

const operations = Object.values(PROMISE.paths as Record<string, Node>).flatMap(
  (path) => Object.values(path as Record<string, Node>),
);

describe('what the client package promises of the daemon', () => {
  it('names every operation the daemon has', () => {
    expect(operations.map(({ operationId }) => operationId as string)).toEqual(
      expect.arrayContaining(Object.keys(OPERATIONS)),
    );
    expect(operations).toHaveLength(Object.keys(OPERATIONS).length);
  });

  it.each(operations.map((operation) => [operation.operationId, operation]))(
    'is still true of %s',
    (id, operation: Node) => {
      const { query, body, answer } = OPERATIONS[id as string]!;
      const asked = ((operation.parameters ?? []) as Node[]).filter(
        (parameter) => parameter.in === 'query',
      );
      const problems = [
        ...(query === undefined
          ? []
          : broken(
              {
                type: 'object',
                properties: Object.fromEntries(
                  asked.map(({ name, schema }) => [name, schema]),
                ),
              },
              actualOf(query, 'input'),
              true,
              'query',
            )),
        ...(body === undefined
          ? []
          : broken(
              operation.requestBody.content['application/json'].schema,
              actualOf(body, 'input'),
              true,
              'body',
            )),
        ...(answer === undefined
          ? []
          : Object.entries(operation.responses as Record<string, Node>)
              .filter(([status]) => status !== 'default')
              .flatMap(([status, response]) =>
                broken(
                  response.content['application/json'].schema,
                  actualOf(answer, 'output'),
                  false,
                  status,
                ),
              )),
      ];
      expect(problems).toEqual([]);
    },
  );

  it('is still true of a state and of a refusal', () => {
    const { ChatState, Error } = PROMISE.components.schemas as Node;
    expect([
      ...broken(ChatState, actualOf(ExternalStateSchema, 'output'), false),
      ...broken(Error, actualOf(ExternalErrorSchema, 'output'), false),
    ]).toEqual([]);
  });

  it('sees a field gone, one renamed deep inside and one more asked for', () => {
    const { Chat } = PROMISE.components.schemas as Node;
    const shorter = ExternalChatSchema.omit({ title: true }).extend({
      agent: z.object({ id: z.string(), label: z.string() }),
    });
    expect(broken(Chat, actualOf(shorter, 'output'), false)).toEqual([
      '/title: required',
      '/title: gone',
      '/agent/name: required',
      '/agent/name: gone',
    ]);
    expect(
      broken(
        PROMISE.paths['/chats'].post.requestBody.content['application/json']
          .schema,
        actualOf(StartChatSchema.extend({ reason: z.string() }), 'input'),
        true,
      ),
    ).toEqual(['/reason: required']);
  });
});
