// @vitest-environment jsdom
import { act, useState } from 'react';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  type PendingTexts,
  usePendingTexts,
} from '../components/committed-text';
import { NameFields, useNameFields } from './name-fields';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

/** Both fields over a stored name, and every string written to it. */
function open(stored: string): {
  written: string[];
  field: (id: 'member-name' | 'member-job') => HTMLInputElement;
  type: (id: 'member-name' | 'member-job', text: string) => void;
  leave: (id: 'member-name' | 'member-job') => void;
  save: () => void;
} {
  const written: string[] = [];
  let pending: PendingTexts | null = null;
  const { root } = openRoot();
  function Harness(): React.JSX.Element {
    const [current, setCurrent] = useState(stored);
    pending = usePendingTexts(() => undefined, 60_000);
    const fields = useNameFields(current, (next) => {
      written.push(next);
      setCurrent(next);
    });
    return (
      <NameFields
        fields={fields}
        jobPlaceholder="Reviews a diff"
        errors={() => null}
        invalid={() => false}
        pending={pending}
        nameRef={null}
      />
    );
  }
  act(() => root.render(<Harness />));
  const field = (id: string): HTMLInputElement =>
    document.querySelector<HTMLInputElement>(`#${id}`)!;
  return {
    written,
    field,
    type: (id, text) =>
      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )!.set!.call(field(id), text);
        field(id).dispatchEvent(new Event('input', { bubbles: true }));
      }),
    leave: (id) =>
      act(() => {
        field(id).focus();
        field(id).blur();
      }),
    save: () => act(() => pending!.commitAll()),
  };
}

describe('an agent’s name as two fields', () => {
  it.each(['Grace  · Reviewer', 'Grace ·  Reviewer ', ' Builder'])(
    'writes nothing for %j when the fields are only visited',
    (stored) => {
      const { written, leave, save } = open(stored);

      leave('member-name');
      leave('member-job');
      save();

      expect(written).toEqual([]);
    },
  );

  it('keeps a separator of the job title when the name changes', () => {
    const { written, field, type, leave } = open('Grace · Code · Review');
    expect(field('member-job').value).toBe('Code · Review');

    type('member-name', 'Ada');
    leave('member-name');

    expect(written.at(-1)).toBe('Ada · Code · Review');
  });

  it('saves the name alone while the job title is empty, never its placeholder', () => {
    const { written, field, type, leave } = open('Builder');
    expect(field('member-job').value).toBe('');
    expect(field('member-job').placeholder).toBe('Reviews a diff');

    type('member-name', 'Mason');
    leave('member-name');

    expect(written.at(-1)).toBe('Mason');
  });

  it('writes both when both were typed before either was saved', () => {
    const { written, type, save } = open('Grace · Reviewer');

    type('member-name', 'Ada');
    type('member-job', 'Planner');
    save();

    expect(written.at(-1)).toBe('Ada · Planner');
  });

  it('moves what follows a separator typed into the name once the field is left', () => {
    const { field, type, leave } = open('Grace');

    type('member-name', 'Ada · Planner');
    expect(field('member-name').value).toBe('Ada · Planner');
    leave('member-name');

    expect(field('member-name').value).toBe('Ada');
    expect(field('member-job').value).toBe('Planner');
  });
});
