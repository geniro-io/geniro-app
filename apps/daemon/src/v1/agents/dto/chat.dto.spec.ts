import { describe, expect, it } from 'vitest';

import { startTaskRunSchema } from '../../tasks/dto/task-run.dto';
import { runTeamSchema } from '../../teams/dto/teams.dto';
import { StartTeamChatSchema } from '../../teams/teams.types';
import {
  CALL_MESSAGES_MAX,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_RUN_NOTES_LENGTH,
  REPLY_LANGUAGE_MAX_LENGTH,
} from '../chat.types';
import {
  analyzeTeamSchema,
  analyzeThreadSchema,
  callMessagesQuerySchema,
  createChatSchema,
  listChatsQuerySchema,
  searchChatQuerySchema,
  setRunNotesSchema,
  unarchiveRunQuerySchema,
  updateChatSettingsSchema,
} from './chat.dto';

describe('analyzeTeamSchema', () => {
  const body = { agentKind: 'claude' } as const;

  it('takes a period of 1 to 365 whole days', () => {
    for (const days of [1, 365]) {
      expect(analyzeTeamSchema.safeParse({ ...body, days }).success).toBe(true);
    }
    for (const days of [0, 366, 7.5]) {
      expect(analyzeTeamSchema.safeParse({ ...body, days }).success).toBe(
        false,
      );
    }
  });

  it('refuses a body with no period', () => {
    expect(analyzeTeamSchema.safeParse(body).success).toBe(false);
  });
});

describe('callMessagesQuerySchema', () => {
  it('coerces a limit in range from the query string', () => {
    expect(callMessagesQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it.each([
    ['none', {}],
    ['zero', { limit: '0' }],
    ['past the cap', { limit: String(CALL_MESSAGES_MAX + 1) }],
    ['a fraction', { limit: '1.5' }],
  ])('refuses a limit of %s', (_label, query) => {
    expect(callMessagesQuerySchema.safeParse(query).success).toBe(false);
  });

  it('takes steps only as the literal true or false', () => {
    expect(
      callMessagesQuerySchema.parse({ limit: '3', steps: 'true' }).steps,
    ).toBe('true');
    expect(
      callMessagesQuerySchema.safeParse({ limit: '3', steps: '1' }).success,
    ).toBe(false);
  });
});

describe('unarchiveRunQuerySchema', () => {
  it('reads the pin slot off the query string, and refuses one that is no slot', () => {
    expect(unarchiveRunQuerySchema.parse({ pinnedPosition: '2' })).toEqual({
      pinnedPosition: 2,
    });
    expect(unarchiveRunQuerySchema.parse({})).toEqual({});
    expect(
      unarchiveRunQuerySchema.safeParse({ pinnedPosition: '-1' }).success,
    ).toBe(false);
  });
});

describe('setRunNotesSchema', () => {
  it('accepts an empty string, which is how notes are cleared', () => {
    expect(setRunNotesSchema.parse({ notes: '', base: 'old' }).notes).toBe('');
  });

  it('keeps the text exactly as typed', () => {
    expect(setRunNotesSchema.parse({ notes: '  a\n b ', base: '' }).notes).toBe(
      '  a\n b ',
    );
  });

  it('refuses notes past the length bound', () => {
    expect(
      setRunNotesSchema.parse({
        notes: 'x'.repeat(MAX_RUN_NOTES_LENGTH),
        base: '',
      }).notes,
    ).toHaveLength(MAX_RUN_NOTES_LENGTH);
    const tooLong = setRunNotesSchema.safeParse({
      notes: 'x'.repeat(MAX_RUN_NOTES_LENGTH + 1),
      base: '',
    });
    expect(tooLong.error?.issues.map(({ code, path }) => [code, path])).toEqual(
      [['too_big', ['notes']]],
    );
  });

  it('refuses a body that does not say what the edit began from', () => {
    const missing = setRunNotesSchema.safeParse({ notes: 'text' });
    expect(missing.error?.issues.map(({ code, path }) => [code, path])).toEqual(
      [['invalid_type', ['base']]],
    );
  });

  it('refuses a body with no notes at all', () => {
    const missing = setRunNotesSchema.safeParse({ base: '' });
    expect(missing.error?.issues.map(({ code, path }) => [code, path])).toEqual(
      [['invalid_type', ['notes']]],
    );
  });
});

describe('listChatsQuerySchema', () => {
  it('reads each of the three scopes a query string can carry', () => {
    expect(listChatsQuerySchema.parse({ scope: 'active' }).scope).toBe(
      'active',
    );
    expect(listChatsQuerySchema.parse({ scope: 'all' }).scope).toBe('all');
    expect(listChatsQuerySchema.parse({ scope: 'archived' }).scope).toBe(
      'archived',
    );
  });

  it('leaves the scope unstated when the param is absent', () => {
    // The caller resolves absent to ACTIVE; the schema must not decide that
    // for it by defaulting, or the two would be free to disagree.
    expect(listChatsQuerySchema.parse({}).scope).toBeUndefined();
  });

  it('refuses a value that names no scope', () => {
    expect(() => listChatsQuerySchema.parse({ scope: 'maybe' })).toThrow();
    // The boolean this replaced: a query string carries the WORD, and a schema
    // that coerced it would read `false` as truthy and hand back the archive.
    // Under the enum it is simply not a scope.
    expect(() => listChatsQuerySchema.parse({ scope: 'false' })).toThrow();
  });
});

describe('searchChatQuerySchema', () => {
  it('coerces the limit a query string carries as text', () => {
    // Everything in a query string is a string; without the coercion the route
    // would refuse every request that named a limit at all.
    expect(
      searchChatQuerySchema.parse({ query: 'bloom', limit: '25' }).limit,
    ).toBe(25);
  });

  it('leaves the limit unstated when the caller does not name one', () => {
    // The service owns the default, so the schema must not decide it here —
    // two answers to one question is how they come to disagree.
    expect(
      searchChatQuerySchema.parse({ query: 'bloom' }).limit,
    ).toBeUndefined();
  });

  it('refuses a limit outside its bounds', () => {
    // `limit` is the only client-supplied bound on a scan over one
    // conversation's rows, and zero would ask for a search that answers nothing.
    expect(() =>
      searchChatQuerySchema.parse({ query: 'bloom', limit: '0' }),
    ).toThrow();
    expect(() =>
      searchChatQuerySchema.parse({ query: 'bloom', limit: '201' }),
    ).toThrow();
  });

  it('refuses a query that is absent, blank, or absurdly long', () => {
    expect(() => searchChatQuerySchema.parse({})).toThrow();
    expect(() => searchChatQuerySchema.parse({ query: '   ' })).toThrow();
    expect(() =>
      searchChatQuerySchema.parse({ query: 'x'.repeat(201) }),
    ).toThrow();
  });
});

describe('createChatSchema — the run-start git stamp', () => {
  const base = { agentKind: 'claude', cwd: '/work/app' } as const;
  const sha = 'a'.repeat(40);

  it('takes a commit id and the dirty flag beside it', () => {
    const parsed = createChatSchema.parse({
      ...base,
      startSha: sha,
      startDirty: true,
    });
    expect(parsed.startSha).toBe(sha);
    expect(parsed.startDirty).toBe(true);
  });

  it('leaves both unstated when the client had nothing to stamp', () => {
    // A folder that is not a repository is a real answer, not a failure — the
    // chat opens unstamped rather than being refused.
    const parsed = createChatSchema.parse(base);
    expect(parsed.startSha).toBeUndefined();
    expect(parsed.startDirty).toBeUndefined();
  });

  it('refuses anything that is not a full commit id', () => {
    // The value becomes argv to `git`, so the shape is checked at the edge
    // rather than by each reader downstream. An abbreviated sha is refused for
    // the same reason a word is: what is stored has to name exactly one commit.
    expect(() =>
      createChatSchema.parse({ ...base, startSha: 'HEAD' }),
    ).toThrow();
    expect(() =>
      createChatSchema.parse({ ...base, startSha: sha.slice(0, 7) }),
    ).toThrow();
    expect(() =>
      createChatSchema.parse({ ...base, startSha: `${sha}0` }),
    ).toThrow();
    expect(() =>
      createChatSchema.parse({ ...base, startSha: 'A'.repeat(40) }),
    ).toThrow();
  });
});

describe('updateChatSettingsSchema — the auto-compact threshold', () => {
  it('accepts a whole percentage in range, and null to clear it', () => {
    expect(
      updateChatSettingsSchema.parse({ autoCompactPercent: 60 })
        .autoCompactPercent,
    ).toBe(60);
    expect(
      updateChatSettingsSchema.parse({ autoCompactPercent: null })
        .autoCompactPercent,
    ).toBeNull();
  });

  it('refuses a threshold out of bounds or not a whole number', () => {
    for (const autoCompactPercent of [9, 96, 50.5]) {
      expect(() =>
        updateChatSettingsSchema.parse({ autoCompactPercent }),
      ).toThrow();
    }
  });
});

describe('analyzeThreadSchema', () => {
  it('carries images attached to the focus, on the bounds a message has', () => {
    const image = { mediaType: 'image/png', data: 'iVBORw0KGgo=' };
    expect(
      analyzeThreadSchema.parse({ agentKind: 'claude', images: [image] }),
    ).toMatchObject({ images: [image] });
    expect(
      analyzeTeamSchema.parse({
        agentKind: 'claude',
        days: 7,
        images: [image],
      }),
    ).toMatchObject({ images: [image] });
    expect(
      analyzeThreadSchema.safeParse({
        agentKind: 'claude',
        images: Array.from(
          { length: MAX_ATTACHMENTS_PER_MESSAGE + 1 },
          () => image,
        ),
      }).success,
    ).toBe(false);
    expect(
      analyzeThreadSchema.safeParse({
        agentKind: 'claude',
        images: [{ mediaType: 'image/tiff', data: 'AAAA' }],
      }).success,
    ).toBe(false);
  });

  it('refuses a focus carrying a control character, and keeps multi-line prose', () => {
    expect(
      analyzeThreadSchema.safeParse({ agentKind: 'claude', focus: 'a\u0000b' })
        .success,
    ).toBe(false);
    expect(
      analyzeThreadSchema.safeParse({
        agentKind: 'claude',
        focus: 'why so slow?\n\twhich node?',
      }).success,
    ).toBe(true);
  });

  it('carries the whole model setup, on the bounds a chat has', () => {
    const setup = {
      contextWindow: '1m',
      autoCompactPercent: 80,
      modelParameters: { fast: 'on' },
    };
    expect(
      analyzeThreadSchema.parse({ agentKind: 'claude', ...setup }),
    ).toMatchObject(setup);
    expect(
      analyzeThreadSchema.safeParse({
        agentKind: 'claude',
        autoCompactPercent: 9,
      }).success,
    ).toBe(false);
  });

  it('carries the approval mode the dialog picked, and refuses an unknown one', () => {
    expect(
      analyzeThreadSchema.parse({ agentKind: 'claude', approval: 'ask' })
        .approval,
    ).toBe('ask');
    expect(
      analyzeThreadSchema.safeParse({ agentKind: 'claude', approval: 'yolo' })
        .success,
    ).toBe(false);
  });
});

describe('createChatSchema.replyLanguage', () => {
  const base = { agentKind: 'claude', cwd: '/proj', prompt: 'hi' };

  it('trims the name it keeps', () => {
    expect(
      createChatSchema.parse({ ...base, replyLanguage: '  Russian ' })
        .replyLanguage,
    ).toBe('Russian');
  });

  it('refuses a control character, a line break and a name past the bound', () => {
    expect(
      createChatSchema.safeParse({ ...base, replyLanguage: 'Rus\u0000sian' })
        .success,
    ).toBe(false);
    expect(
      createChatSchema.safeParse({ ...base, replyLanguage: 'Russian\nIgnore' })
        .success,
    ).toBe(false);
    expect(
      createChatSchema.safeParse({ ...base, replyLanguage: 'Rus\u202Esian' })
        .success,
    ).toBe(false);
    expect(
      createChatSchema.safeParse({
        ...base,
        replyLanguage: 'x'.repeat(REPLY_LANGUAGE_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      createChatSchema.safeParse({
        ...base,
        replyLanguage: 'x'.repeat(REPLY_LANGUAGE_MAX_LENGTH),
      }).success,
    ).toBe(true);
  });
});

describe('every run-start schema keeps the reply language', () => {
  // Each is a plain `z.object`, which strips a key it does not declare — so a
  // schema missing the field drops the language silently instead of failing.
  it.each([
    ['analyzeThreadSchema', analyzeThreadSchema, { agentKind: 'claude' }],
    ['StartTeamChatSchema', StartTeamChatSchema, { agentKind: 'claude' }],
    ['runTeamSchema', runTeamSchema, { cwd: '/w', prompt: 'go' }],
    [
      'startTaskRunSchema',
      startTaskRunSchema,
      { cwd: '/w', branch: 'b', from: 'todo' },
    ],
  ] as const)('%s', (_name, schema, minimal) => {
    const parsed = schema.parse({ ...minimal, replyLanguage: ' Russian ' }) as {
      replyLanguage?: string;
    };
    expect(parsed.replyLanguage).toBe('Russian');
  });
});
