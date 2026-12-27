import { useRef, useState } from 'react';

import type { PendingTexts } from '../components/committed-text';
import { FieldRow, MemberInputField } from './member-fields';
import { joinName, type NameParts, splitName } from './member-person';

export interface NameFieldsState extends NameParts {
  /** Writes one field, joined with the other as it stands now. */
  write: (change: Partial<NameParts>) => void;
  /** A separator typed into the name moves what follows it to the job title. */
  settle: () => void;
}

/**
 * An agent's stored name as two fields. What is on screen is kept apart from
 * the stored string until another string arrives from outside, so nothing is
 * written, and no spacing changed, before one of the fields is edited.
 */
export function useNameFields(
  stored: string,
  onStore: (name: string) => void,
): NameFieldsState {
  const held = useRef({ stored, parts: splitName(stored) });
  const [, redraw] = useState(0);
  if (held.current.stored !== stored) {
    held.current = { stored, parts: splitName(stored) };
  }
  const { name, job } = held.current.parts;
  return {
    name,
    job,
    write: (change) => {
      const parts = { ...held.current.parts, ...change };
      held.current = { stored: joinName(parts), parts };
      onStore(held.current.stored);
    },
    settle: () => {
      const { parts } = held.current;
      const settled = splitName(joinName(parts));
      if (settled.name !== parts.name.trim()) {
        held.current = { ...held.current, parts: settled };
        redraw((count) => count + 1);
      }
    },
  };
}

/** The Name and Job title of an agent. */
export function NameFields({
  fields,
  jobPlaceholder,
  errors,
  invalid,
  pending,
  nameRef,
}: {
  fields: NameFieldsState;
  /** What stands for a job title while there is none; it is never saved. */
  jobPlaceholder: string;
  errors: (field: 'name' | 'job') => React.ReactNode;
  invalid: (field: 'name' | 'job') => boolean;
  pending: PendingTexts | null;
  nameRef: React.Ref<HTMLInputElement>;
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Name" htmlFor="member-name">
        <MemberInputField
          pending={pending}
          ref={nameRef}
          id="member-name"
          value={fields.name}
          autoComplete="off"
          aria-invalid={invalid('name') || undefined}
          onCommit={(name) => fields.write({ name })}
          onLeave={fields.settle}
        />
        {errors('name')}
      </FieldRow>
      <FieldRow label="Job title" htmlFor="member-job" hint="Optional">
        <MemberInputField
          pending={pending}
          id="member-job"
          value={fields.job}
          placeholder={jobPlaceholder}
          className="text-ellipsis"
          autoComplete="off"
          aria-invalid={invalid('job') || undefined}
          onCommit={(job) => fields.write({ job })}
        />
        {errors('job')}
      </FieldRow>
    </>
  );
}
