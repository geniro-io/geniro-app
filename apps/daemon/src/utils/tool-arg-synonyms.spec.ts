import { describe, expect, it } from 'vitest';

import {
  applyArgSynonyms,
  clampCount,
  countFromText,
  leadWithCall,
  positiveCount,
  readCounts,
  withSynonymProperties,
} from './tool-arg-synonyms';

describe('applyArgSynonyms', () => {
  const synonyms = { monitor: 'id', monitor_id: 'id' };

  it('renames a synonym to the name the tool reads and keeps the other arguments', () => {
    expect(applyArgSynonyms({ monitor: 'm1', limit: 5 }, synonyms)).toEqual({
      ok: true,
      args: { id: 'm1', limit: 5 },
    });
  });

  it('accepts a duplicate that agrees with the name it stands for', () => {
    expect(applyArgSynonyms({ id: 'm1', monitor: 'm1' }, synonyms)).toEqual({
      ok: true,
      args: { id: 'm1' },
    });
    expect(
      applyArgSynonyms({ monitor: 'm1', monitor_id: 'm1' }, synonyms),
    ).toEqual({ ok: true, args: { id: 'm1' } });
  });

  it('refuses a duplicate that disagrees, naming both names', () => {
    expect(applyArgSynonyms({ id: 'm1', monitor: 'm2' }, synonyms)).toEqual({
      ok: false,
      error:
        'send id once — id and monitor name the same argument and disagree',
    });
    expect(
      applyArgSynonyms({ monitor: 'm1', monitor_id: 'm2' }, synonyms),
    ).toEqual({
      ok: false,
      error:
        'send id once — monitor and monitor_id name the same argument and disagree',
    });
  });

  it('adds the two values to a refusal when asked to', () => {
    expect(
      applyArgSynonyms({ id: 'm1', monitor: 'm2' }, synonyms, {
        showValues: true,
      }),
    ).toEqual({
      ok: false,
      error:
        'send id once — id and monitor name the same argument and disagree ("m1" and "m2")',
    });
  });

  it('takes the name over a disagreeing synonym when canonicalWins, in either order', () => {
    expect(
      applyArgSynonyms({ id: 'm1', monitor: 'm2' }, synonyms, {
        canonicalWins: true,
      }),
    ).toEqual({ ok: true, args: { id: 'm1' } });
    expect(
      applyArgSynonyms({ monitor: 'm2', id: 'm1' }, synonyms, {
        canonicalWins: true,
      }),
    ).toEqual({ ok: true, args: { id: 'm1' } });
  });

  it('still refuses two disagreeing synonyms with no name beside them when canonicalWins', () => {
    expect(
      applyArgSynonyms({ monitor: 'm1', monitor_id: 'm2' }, synonyms, {
        canonicalWins: true,
      }),
    ).toEqual({
      ok: false,
      error:
        'send id once — monitor and monitor_id name the same argument and disagree',
    });
  });

  it('ignores a null synonym beside the name it stands for, in either order', () => {
    expect(applyArgSynonyms({ id: 'm1', monitor: null }, synonyms)).toEqual({
      ok: true,
      args: { id: 'm1', monitor: null },
    });
    expect(applyArgSynonyms({ monitor: null, id: 'm1' }, synonyms)).toEqual({
      ok: true,
      args: { monitor: null, id: 'm1' },
    });
  });

  it('reads a null name as absent, so a synonym sent with it is the value', () => {
    expect(applyArgSynonyms({ id: null, monitor: 'm1' }, synonyms)).toEqual({
      ok: true,
      args: { id: 'm1' },
    });
    expect(applyArgSynonyms({ monitor: 'm1', id: null }, synonyms)).toEqual({
      ok: true,
      args: { id: 'm1' },
    });
  });

  it('reads an argument named like an Object prototype member as itself, not as a synonym', () => {
    expect(
      applyArgSynonyms({ constructor: 'x', monitor: 'm1' }, synonyms),
    ).toEqual({ ok: true, args: { constructor: 'x', id: 'm1' } });
    expect(applyArgSynonyms({ toString: 'x' }, synonyms)).toEqual({
      ok: true,
      args: { toString: 'x' },
    });
  });

  it('keeps an argument named __proto__ as its own key, so a strict reader refuses it', () => {
    const read = applyArgSynonyms(JSON.parse('{"__proto__":"x"}'), synonyms);

    expect(read.ok && Object.keys(read.args)).toEqual(['__proto__']);
  });
});

describe('withSynonymProperties', () => {
  const schema = {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'The monitor.' },
      limit: { type: 'number', description: 'How many.' },
    },
    required: ['id'],
    additionalProperties: false,
  };

  it('declares each synonym right after the name it stands for', () => {
    const declared = withSynonymProperties(schema, {
      monitor: 'id',
      monitor_id: 'id',
      max: 'limit',
    });

    expect(Object.keys(declared.properties as object)).toEqual([
      'id',
      'monitor',
      'monitor_id',
      'limit',
      'max',
    ]);
    expect((declared.properties as Record<string, unknown>).monitor).toEqual({
      type: 'string',
      description: 'Same as `id` — send one of them.',
    });
  });

  it('drops a required target and says one of its synonyms is required', () => {
    const declared = withSynonymProperties(schema, { monitor: 'id' });

    expect(declared.required).toBeUndefined();
    expect(
      (declared.properties as Record<string, { description: string }>).id!
        .description,
    ).toBe('The monitor. Required (or one of `monitor`).');
  });

  it('keeps the required names no synonym stands for', () => {
    const declared = withSynonymProperties(
      { ...schema, required: ['id', 'limit'] },
      { monitor: 'id' },
    );

    expect(declared.required).toEqual(['limit']);
  });

  it('leaves a target that is not required as it was', () => {
    const declared = withSynonymProperties(
      { ...schema, required: [] },
      { monitor: 'id' },
    );

    expect((declared.properties as Record<string, unknown>).id).toEqual(
      schema.properties.id,
    );
    expect(declared.required).toBeUndefined();
  });
});

describe('clampCount', () => {
  it('reads a count past the maximum as the maximum', () => {
    expect(clampCount({ limit: 250, query: 'x' }, 'limit', 200)).toEqual({
      limit: 200,
      query: 'x',
    });
  });

  it('leaves a count within the maximum, a missing one and a non-number as they are', () => {
    expect(clampCount({ limit: 200 }, 'limit', 200)).toEqual({ limit: 200 });
    expect(clampCount({ query: 'x' }, 'limit', 200)).toEqual({ query: 'x' });
    expect(clampCount({ limit: '250' }, 'limit', 200)).toEqual({
      limit: '250',
    });
  });
});

describe('a count a model sent as text', () => {
  it('reads digit text as the number and leaves anything else as it came', () => {
    expect(countFromText(' 41 ')).toBe(41);
    for (const value of ['41a', '-1', '1.5', '', '2026-12-01', null, 7]) {
      expect(countFromText(value)).toBe(value);
    }
  });

  it('takes a count from 1 up, as a number or its digits, and nothing else', () => {
    expect(positiveCount(3)).toBe(3);
    expect(positiveCount('3')).toBe(3);
    for (const value of [0, '0', -1, 1.5, 'three', null, undefined]) {
      expect(positiveCount(value)).toBeNull();
    }
  });

  it('reads only the named counts, and adds none that was not sent', () => {
    expect(
      readCounts({ since: '4', author: '4' }, ['since', 'before']),
    ).toStrictEqual({ since: 4, author: '4' });
  });
});

describe('leadWithCall', () => {
  it('puts the right call on its own first line, then the reason', () => {
    expect(leadWithCall('call x({})', 'name is wrong')).toBe(
      'call x({})\nname is wrong',
    );
  });
});
