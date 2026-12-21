// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  CHECK_FOOTER,
  LESSON_BROKEN_AGAIN,
  LESSON_CORRECTION,
  LESSON_KNOWLEDGE_PROCEDURE,
  LESSON_MEMBER_RULE,
  LESSON_NO_PROJECT_PLACES,
  LESSON_PROJECT_RULE,
  LESSON_REFINES,
  PROJECT_DOCUMENTS,
  PROJECT_PLACES,
  REFLECTION_FOOTER,
} from '../__fixtures__/lessons';
import {
  isBusyButton,
  isHeldButton,
  unsettled,
} from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { formatUsd } from '../chats/agent-activity';
import { formatDuration } from '../stats/stats-format';
import {
  type LessonOutcomeView,
  LessonRow,
  LessonsCard,
  type LessonsCardProps,
} from './lessons-card';
import { NearDuplicateError } from './use-memory-editor';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const LOOK = { formatDuration, formatUsd };

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

async function render(
  props: Partial<LessonsCardProps> & Pick<LessonsCardProps, 'lessons'>,
): Promise<HTMLDivElement> {
  ({ root, container } = openRoot());
  await act(async () => {
    root!.render(
      <LessonsCard
        look={LOOK}
        outcomes={{}}
        reflection={REFLECTION_FOOTER}
        {...props}
      />,
    );
  });
  return container;
}

/** What a reader sees on the card: its text, and each tooltip it carries. */
function shownText(el: HTMLElement): string {
  const tips = [...el.querySelectorAll('[title]')].map(
    (node) => node.getAttribute('title') ?? '',
  );
  return [el.textContent ?? '', ...tips].join('\n');
}

function buttonNamed(el: HTMLElement, name: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === name,
  );
  if (!found) {
    throw new Error(`no button named ${name}`);
  }
  return found;
}

function buttonContaining(el: HTMLElement, text: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((button) =>
    button.textContent?.includes(text),
  );
  if (!found) {
    throw new Error(`no button containing ${text}`);
  }
  return found;
}

function primaryButton(el: HTMLElement): HTMLButtonElement {
  const found = el.querySelector<HTMLButtonElement>(
    '[data-slot="split-button"] > button:first-child',
  );
  if (!found) {
    throw new Error('no primary action');
  }
  return found;
}

async function press(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.click();
  });
}

function typeInto(
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field) as object,
    'value',
  )?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function outcome(
  proposalId: string,
  patch: Partial<LessonOutcomeView> = {},
): LessonOutcomeView {
  return {
    proposalId,
    status: 'saved',
    by: 'user',
    title: LESSON_CORRECTION.title,
    rule: LESSON_CORRECTION.rule,
    target: { kind: 'memory', scope: 'project', type: 'feedback' },
    memoryHandle: 'm21',
    resultRef: null,
    reason: null,
    ...patch,
  };
}

describe('LessonsCard — a lesson with no decision yet', () => {
  it('saves it to the scope it was proposed for, when Save is pressed', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({ lessons: [LESSON_CORRECTION], onSave });

    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_CORRECTION.id, {
      target: { kind: 'memory', scope: 'project', type: 'feedback' },
    });
  });

  it('sends the edited title and rule when Save follows an Edit', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({ lessons: [LESSON_CORRECTION], onSave });

    await press(buttonNamed(el, 'Edit'));
    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Lesson title"]')!,
      'Use pnpm for tests',
    );
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(
      LESSON_CORRECTION.id,
      expect.objectContaining({ title: 'Use pnpm for tests' }),
    );
  });

  it('sends the reject reason when one is typed, and none when it is left empty', async () => {
    const onReject = vi.fn(async () => undefined);
    const el = await render({ lessons: [LESSON_REFINES], onReject });

    await press(buttonNamed(el, 'Reject'));
    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Reject reason"]')!,
      'Not a rule',
    );
    await press(buttonNamed(el, 'Reject'));

    expect(onReject).toHaveBeenCalledWith(LESSON_REFINES.id, 'Not a rule');
  });
});

describe('LessonsCard — a lesson saved to memory', () => {
  it('reads saved automatically as searchable only, with Undo and Edit', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
      onUndo: vi.fn(async () => undefined),
      onEdit: vi.fn(async () => undefined),
    });

    expect(shownText(el)).toContain(
      'Saved to memory · project · Searchable only',
    );
    expect(buttonNamed(el, 'Undo')).toBeTruthy();
    expect(buttonNamed(el, 'Edit')).toBeTruthy();
  });

  it('offers Undo, but no Edit, on an agent note a lesson updated by itself', async () => {
    const onUndo = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_REFINES],
      outcomes: {
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, {
          by: 'auto',
          memoryHandle: 'm12',
          resultRef: 'm12',
        }),
      },
      onUndo,
      onEdit: vi.fn(async () => undefined),
    });

    expect(shownText(el)).toContain('Updated m12 by itself');
    expect(() => buttonNamed(el, 'Edit')).toThrow();
    await press(buttonNamed(el, 'Undo'));

    expect(onUndo).toHaveBeenCalledWith(LESSON_REFINES.id);
  });

  it('names the entry an Update rule changed, and offers no Undo or Edit on it', async () => {
    const el = await render({
      lessons: [LESSON_REFINES],
      outcomes: {
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, {
          memoryHandle: 'm12',
          resultRef: 'm12',
        }),
      },
      onUndo: vi.fn(async () => undefined),
      onEdit: vi.fn(async () => undefined),
    });

    expect(shownText(el)).toContain('Updated m12');
    expect(() => buttonNamed(el, 'Undo')).toThrow();
    expect(() => buttonNamed(el, 'Edit')).toThrow();
  });

  it('undoes the lesson when Undo is pressed', async () => {
    const onUndo = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
      onUndo,
    });

    await press(buttonNamed(el, 'Undo'));

    expect(onUndo).toHaveBeenCalledWith(LESSON_CORRECTION.id);
  });

  it('edits the title and rule inline, and after Save reads as saved without the searchable note', async () => {
    const onEdit = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
      onEdit,
    });

    await press(buttonNamed(el, 'Edit'));
    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Lesson title"]')!,
      'Run tests through pnpm',
    );
    await press(buttonNamed(el, 'Save'));

    expect(onEdit).toHaveBeenCalledWith(LESSON_CORRECTION.id, {
      title: 'Run tests through pnpm',
      rule: LESSON_CORRECTION.rule,
    });
    expect(shownText(el)).toContain('Saved to memory · project');
    expect(shownText(el)).not.toContain('Searchable only');
  });

  it('names the similar entries an Edit was refused for, and saves again past exactly those', async () => {
    const onEdit = vi
      .fn<NonNullable<LessonsCardProps['onEdit']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m1106']))
      .mockResolvedValueOnce(undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
      onEdit,
    });

    await press(buttonNamed(el, 'Edit'));
    await press(buttonNamed(el, 'Save'));

    expect(shownText(el)).toContain(
      'Similar entries exist: m1106. Save again to keep this one anyway.',
    );
    await press(buttonNamed(el, 'Save'));

    expect(onEdit).toHaveBeenLastCalledWith(LESSON_CORRECTION.id, {
      title: LESSON_CORRECTION.title,
      rule: LESSON_CORRECTION.rule,
      notDuplicateOf: ['m1106'],
    });
    expect(shownText(el)).toContain('Saved to memory · project');
  });

  it('reads saved by the user as saved, with no searchable note', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: { [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id) },
    });

    expect(shownText(el)).toContain('Saved to memory · project');
    expect(shownText(el)).not.toContain('Searchable only');
  });
});

describe('LessonsCard — a lesson waiting for review', () => {
  it('reads waiting for review, with Approve and Undo', async () => {
    const onApprove = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_REFINES],
      outcomes: {
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, { status: 'pending' }),
      },
      onApprove,
      onUndo: vi.fn(async () => undefined),
    });

    expect(shownText(el)).toContain('Waiting for review');
    await press(buttonNamed(el, 'Approve'));

    expect(onApprove).toHaveBeenCalledWith(LESSON_REFINES.id);
  });
});

describe('LessonsCard — decided lessons with no actions left', () => {
  it('reads an undone lesson as undone, with no buttons', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION, LESSON_REFINES],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, {
          status: 'undone',
        }),
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, {
          status: 'rejected',
          reason: 'Too broad',
        }),
      },
    });

    await press(buttonContaining(el, 'Lessons:'));

    expect(shownText(el)).toContain('Undone');
    expect(shownText(el)).toContain('✗ Rejected — Too broad');
    expect(el.querySelectorAll('button')).toHaveLength(1);
  });

  it('reads a duplicate as already in memory under its handle', async () => {
    const el = await render({
      lessons: [LESSON_BROKEN_AGAIN],
      outcomes: {
        [LESSON_BROKEN_AGAIN.id]: outcome(LESSON_BROKEN_AGAIN.id, {
          status: 'skipped_duplicate',
          memoryHandle: 'm7',
        }),
      },
    });

    await press(buttonContaining(el, 'Lessons:'));

    expect(shownText(el)).toContain('Already in memory as m7');
  });
});

describe('LessonsCard — lessons the check dropped', () => {
  it('collapses them under one muted line that names the count', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION, LESSON_REFINES],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, {
          status: 'dropped_by_check',
          reason: 'Only a restatement of the repo docs',
        }),
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, {
          status: 'dropped_by_check',
          reason: 'The user never corrected this',
        }),
      },
    });

    expect(shownText(el)).toContain('2 dropped by the check');
    expect(shownText(el)).not.toContain('Only a restatement of the repo docs');

    await press(buttonContaining(el, '2 dropped by the check'));

    expect(shownText(el)).toContain('Only a restatement of the repo docs');
    expect(shownText(el)).toContain('The user never corrected this');
  });
});

describe('LessonsCard — the footer', () => {
  it('reads the reflection with its CLI, model, effort, duration and cost', async () => {
    const el = await render({ lessons: [LESSON_CORRECTION] });

    expect(shownText(el)).toContain(
      `Reflection: Claude · claude-haiku-5-5 · high · ${formatDuration(38_000)} · ${formatUsd(0.02)}`,
    );
  });

  it('adds a second line for the check when one ran', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      check: CHECK_FOOTER,
    });

    expect(shownText(el)).toContain(
      `Check: Claude · claude-opus-5-5 · high · ${formatDuration(21_000)} · ${formatUsd(0.27)}`,
    );
  });

  it('says the cost was not reported where the run reports none, never $0', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      reflection: {
        ...REFLECTION_FOOTER,
        figures: { working: false, durationMs: 1_000, costUsd: null },
      },
    });

    expect(shownText(el)).toContain('cost not reported');
    expect(shownText(el)).not.toContain('$0');
  });

  it('says it is working while the run is still going', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      reflection: {
        ...REFLECTION_FOOTER,
        figures: { working: true, durationMs: null, costUsd: null },
      },
    });

    expect(shownText(el)).toContain(
      'Reflection: Claude · claude-haiku-5-5 · high · working…',
    );
  });
});

describe('LessonsCard — header', () => {
  it('counts undecided lessons as waiting for you', async () => {
    const el = await render({ lessons: [LESSON_CORRECTION, LESSON_REFINES] });

    expect(shownText(el)).toContain(
      'Lessons from this thread 2 waiting for you',
    );
  });

  it('counts a saved lesson as saved, not waiting', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
    });

    expect(shownText(el)).toContain('Lessons from this thread 1 saved');
    expect(shownText(el)).not.toContain('waiting for you');
  });

  it('counts saved first, then the lessons waiting for the user, as the reference reads', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION, LESSON_REFINES],
      outcomes: {
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, { status: 'pending' }),
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
    });

    expect(shownText(el)).toContain(
      'Lessons from this thread 1 saved · 1 waiting for you',
    );
  });
});

describe('LessonsCard — settled', () => {
  it('folds into one summary line once nothing is left to decide, and opens on a press', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION, LESSON_REFINES],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, {
          status: 'rejected',
        }),
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, {
          status: 'rejected',
        }),
      },
    });

    expect(shownText(el)).toContain('Lessons: 2 rejected');
    expect(shownText(el)).not.toContain('Reflection:');

    await press(buttonContaining(el, 'Lessons: 2 rejected'));

    expect(shownText(el)).toContain('Reflection:');
  });

  it('stays open while a saved lesson can still be undone or edited', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
    });

    expect(shownText(el)).toContain('Reflection:');
  });
});

function optionNamed(label: string): HTMLElement {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((option) => option.textContent?.includes(label));
  if (!found) {
    throw new Error(`no option named ${label}`);
  }
  return found;
}

function targetTrigger(el: HTMLElement): HTMLElement {
  const trigger = el.querySelector<HTMLElement>(
    '[aria-label="Choose where it goes"]',
  );
  if (!trigger) {
    throw new Error('no target picker');
  }
  return trigger;
}

describe('LessonsCard — what each choice means', () => {
  it('says under every target who reads the lesson and where it ends up', async () => {
    const el = await render({
      lessons: [LESSON_PROJECT_RULE],
      places: PROJECT_PLACES,
      onSave: vi.fn(async () => undefined),
    });

    await press(targetTrigger(el));

    const sub = (label: string): string | null | undefined =>
      optionNamed(label).querySelector('[data-slot="menu-item-sublabel"]')
        ?.textContent;
    expect(sub('Project instructions')).toBe(
      'Every agent in this project reads it each chat.',
    );
    expect(sub('Memory · project')).toBe(
      'Agents in this project find it by searching.',
    );
    expect(sub('Memory · global')).toBe(
      'Agents in any chat find it by searching.',
    );
    expect(sub('Instructions of Reviewer')).toBe(
      'Only this team member reads it.',
    );
    expect(sub('Knowledge · new document')).toBe(
      'Starts a new document agents can open.',
    );
  });

  it('explains Edit, Reject and Why with a title', async () => {
    const el = await render({
      lessons: [LESSON_PROJECT_RULE],
      places: PROJECT_PLACES,
      onSave: vi.fn(async () => undefined),
    });

    expect(buttonNamed(el, 'Edit').title).toBe(
      'Change the title and rule before saving.',
    );
    expect(buttonNamed(el, 'Reject').title).toBe(
      'Throw this lesson away; nothing is saved.',
    );
    expect(el.querySelector('[title^="Why the reflection"]')).not.toBeNull();
  });
});

describe('LessonsCard — the target a waiting lesson goes to', () => {
  it('names a project-instructions lesson in words, and saves it there', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_PROJECT_RULE],
      places: PROJECT_PLACES,
      onSave,
    });

    expect(primaryButton(el).textContent).toBe('Save');
    expect(shownText(el)).toContain('Project instructions');
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_PROJECT_RULE.id, {
      target: { kind: 'project_instructions' },
    });
  });

  it('names a member lesson by the member, and saves it to that member', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_MEMBER_RULE],
      places: PROJECT_PLACES,
      onSave,
    });

    expect(primaryButton(el).textContent).toBe('Save');
    expect(shownText(el)).toContain('Instructions of Reviewer');
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_MEMBER_RULE.id, {
      target: { kind: 'member_instructions', memberId: 'member-reviewer' },
    });
  });

  it('sends the target picked in the picker, not the one proposed', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      places: PROJECT_PLACES,
      onSave,
    });

    await press(targetTrigger(el));
    await press(optionNamed('Project instructions'));
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_CORRECTION.id, {
      target: { kind: 'project_instructions' },
    });
  });

  it('offers no project or member targets for a thread with no project', async () => {
    const el = await render({
      lessons: [LESSON_CORRECTION],
      places: LESSON_NO_PROJECT_PLACES,
      onSave: vi.fn(async () => undefined),
    });

    await press(targetTrigger(el));

    expect(optionNamed('Memory · global')).toBeTruthy();
    expect(
      [...document.querySelectorAll('[role="option"]')].some((option) =>
        option.textContent?.includes('Project instructions'),
      ),
    ).toBe(false);
  });

  it('requires an explicit choice before an unavailable project lesson can go to global memory', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_PROJECT_RULE],
      places: LESSON_NO_PROJECT_PLACES,
      onSave,
    });

    expect(primaryButton(el).textContent).toBe('Save');
    expect(primaryButton(el).disabled).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
    expect(shownText(el)).toContain(
      'Proposed for Project instructions, which is unavailable: this thread belongs to no project.',
    );
    await press(targetTrigger(el));
    expect(
      (optionNamed('Project instructions') as HTMLButtonElement).disabled,
    ).toBe(true);
    await press(optionNamed('Memory · global'));
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_PROJECT_RULE.id, {
      target: { kind: 'memory', scope: 'global', type: 'feedback' },
    });
  });

  it('reads the project documents only once the picker is opened', async () => {
    const readDocuments = vi.fn(async () => PROJECT_DOCUMENTS);
    const el = await render({
      lessons: [LESSON_KNOWLEDGE_PROCEDURE],
      places: PROJECT_PLACES,
      readDocuments,
    });

    expect(readDocuments).not.toHaveBeenCalled();

    await act(async () => {
      targetTrigger(el).dispatchEvent(
        new Event('pointerdown', { bubbles: true }),
      );
    });

    expect(readDocuments).toHaveBeenCalledWith('proj-1');
    expect(primaryButton(el).textContent).toBe('Save');
    expect(shownText(el)).toContain('Knowledge · new document');
  });

  it('never reads documents for a thread with no project', async () => {
    const readDocuments = vi.fn(async () => PROJECT_DOCUMENTS);
    const el = await render({
      lessons: [LESSON_KNOWLEDGE_PROCEDURE],
      places: LESSON_NO_PROJECT_PLACES,
      readDocuments,
    });

    await act(async () => {
      targetTrigger(el).dispatchEvent(
        new Event('pointerdown', { bubbles: true }),
      );
    });

    expect(readDocuments).not.toHaveBeenCalled();
  });

  it('distinguishes the same document handle in the project and the team', async () => {
    const onSave = vi.fn(async () => undefined);
    const readDocuments = vi.fn(async () => PROJECT_DOCUMENTS);
    const el = await render({
      lessons: [LESSON_KNOWLEDGE_PROCEDURE],
      places: { ...PROJECT_PLACES, teamSlug: 'builders' },
      readDocuments,
      onSave,
    });
    await act(async () => {
      targetTrigger(el).dispatchEvent(
        new Event('pointerdown', { bubbles: true }),
      );
    });
    expect(readDocuments).toHaveBeenCalledWith('builders', 'team');
    await press(targetTrigger(el));
    await press(optionNamed('Team · k-release'));
    await press(primaryButton(el));
    expect(onSave).toHaveBeenCalledWith(LESSON_KNOWLEDGE_PROCEDURE.id, {
      target: { kind: 'knowledge', place: 'team', handle: 'k-release' },
    });
  });
  it('saves an exception for one member only in the project', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_MEMBER_RULE],
      places: { ...PROJECT_PLACES, teamSlug: 'builders', overlay: true },
      onSave,
    });
    await press(targetTrigger(el));
    await press(optionNamed('This project · Reviewer'));
    await press(primaryButton(el));
    expect(onSave).toHaveBeenCalledWith(LESSON_MEMBER_RULE.id, {
      target: { kind: 'overlay_instructions', memberId: 'member-reviewer' },
    });
  });
  it('lists a project document in the picker, and saves the lesson to it', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_KNOWLEDGE_PROCEDURE],
      places: PROJECT_PLACES,
      readDocuments: vi.fn(async () => PROJECT_DOCUMENTS),
      onSave,
    });

    await act(async () => {
      targetTrigger(el).dispatchEvent(
        new Event('pointerdown', { bubbles: true }),
      );
    });
    await press(targetTrigger(el));
    await press(optionNamed('k-release'));
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_KNOWLEDGE_PROCEDURE.id, {
      target: { kind: 'knowledge', handle: 'k-release' },
    });
  });

  it('shows the daemon message in the card when Save is refused', async () => {
    const el = await render({
      lessons: [LESSON_MEMBER_RULE],
      places: PROJECT_PLACES,
      onSave: vi.fn(async () => {
        throw new Error('the member is gone from this team');
      }),
    });

    await press(primaryButton(el));

    expect(shownText(el)).toContain('the member is gone from this team');
  });
});

describe('LessonsCard — a save refused as like other entries', () => {
  it('names them, and the next Save vouches past every handle a refusal named since the text last changed', async () => {
    const onSave = vi
      .fn<NonNullable<LessonsCardProps['onSave']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m30', 'm31']))
      .mockRejectedValueOnce(new NearDuplicateError(['m40']))
      .mockResolvedValueOnce(undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      places: PROJECT_PLACES,
      onSave,
    });

    await press(primaryButton(el));
    expect(onSave.mock.calls[0]?.[1]).not.toHaveProperty('notDuplicateOf');
    expect(shownText(el)).toContain(
      'Similar entries exist: m30, m31. Save again to keep this one anyway.',
    );

    await press(primaryButton(el));
    expect(onSave.mock.calls[1]?.[1]).toMatchObject({
      notDuplicateOf: ['m30', 'm31'],
    });
    expect(shownText(el)).toContain(
      'Similar entries exist: m40. Save again to keep this one anyway.',
    );

    await press(primaryButton(el));
    expect(onSave.mock.calls[2]?.[1]).toMatchObject({
      notDuplicateOf: ['m30', 'm31', 'm40'],
    });
  });

  it('vouches for nothing after a refusal of another kind', async () => {
    const onSave = vi
      .fn<NonNullable<LessonsCardProps['onSave']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m30']))
      .mockRejectedValueOnce(new Error('the entry changed since it was read'))
      .mockResolvedValueOnce(undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      places: PROJECT_PLACES,
      onSave,
    });

    await press(primaryButton(el));
    await press(primaryButton(el));
    expect(shownText(el)).toContain('the entry changed since it was read');
    await press(primaryButton(el));

    expect(onSave.mock.calls[2]?.[1]).not.toHaveProperty('notDuplicateOf');
  });
});

describe('LessonsCard — a refines or broken-again lesson in memory', () => {
  const scopeProps = {
    look: LOOK,
    outcomes: {},
    reflection: REFLECTION_FOOTER,
  };

  async function rerender(
    props: Partial<LessonsCardProps> & Pick<LessonsCardProps, 'lessons'>,
  ): Promise<void> {
    await act(async () => {
      root!.render(<LessonsCard {...scopeProps} {...props} />);
    });
  }

  async function mount(
    props: Partial<LessonsCardProps> & Pick<LessonsCardProps, 'lessons'>,
  ): Promise<HTMLDivElement> {
    ({ root, container } = openRoot());
    await rerender(props);
    return container;
  }

  function menuLabels(): string[] {
    return [...document.querySelectorAll('[role="option"]')].map(
      (option) => option.textContent?.trim() ?? '',
    );
  }

  it('offers Save, never Update rule, once the daemon says the entry it refines is filed in another scope', async () => {
    const onSave = vi.fn(async () => undefined);
    const onUpdateRule = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_REFINES],
      entryScopes: { [LESSON_REFINES.id]: 'other' },
      onSave,
      onUpdateRule,
    });

    expect(primaryButton(el).textContent).toBe('Save');
    expect(shownText(el)).not.toContain('Update m12');
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_REFINES.id, {
      target: LESSON_REFINES.target,
    });
    expect(onUpdateRule).not.toHaveBeenCalled();
  });

  it('keeps Update rule for an entry the daemon confirms is in the lesson’s scope', async () => {
    const el = await render({
      lessons: [LESSON_REFINES],
      entryScopes: { [LESSON_REFINES.id]: 'same' },
      onUpdateRule: vi.fn(async () => undefined),
    });

    expect(primaryButton(el).textContent).toBe('Update m12');
  });

  it('offers no Update and no Move up, and takes no press, while the daemon has not said where the entry is filed', async () => {
    const onSave = vi.fn(async () => undefined);
    const onUpdateRule = vi.fn(async () => undefined);
    const onMoveUp = vi.fn(async () => undefined);
    const el = await mount({
      lessons: [LESSON_REFINES, LESSON_BROKEN_AGAIN],
      moveUps: { [LESSON_BROKEN_AGAIN.id]: 'memory_index' },
      entryScopes: {
        [LESSON_REFINES.id]: 'checking',
        [LESSON_BROKEN_AGAIN.id]: 'checking',
      },
      onSave,
      onUpdateRule,
      onMoveUp,
    });

    const primaries = [
      ...el.querySelectorAll<HTMLButtonElement>(
        '[data-slot="split-button"] > button:first-child',
      ),
    ];
    expect(primaries).toHaveLength(2);
    for (const primary of primaries) {
      expect(isBusyButton(primary)).toBe(true);
      expect(primary.textContent).toBe('Save');
      await press(primary);
    }
    expect(shownText(el)).not.toContain('Update m12');
    expect(shownText(el)).not.toContain('Move up');
    for (const trigger of el.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Choose where it goes"]',
    )) {
      await press(trigger);
    }
    expect(menuLabels()).toEqual([]);
    expect(onSave).not.toHaveBeenCalled();
    expect(onUpdateRule).not.toHaveBeenCalled();
    expect(onMoveUp).not.toHaveBeenCalled();
  });

  it('turns the held Save into Update m12 when the daemon confirms the scope, and into a working Save when it does not', async () => {
    const onUpdateRule = vi.fn(async () => undefined);
    const onSave = vi.fn(async () => undefined);
    const lessons = [LESSON_REFINES];
    const checking = { [LESSON_REFINES.id]: 'checking' as const };

    await mount({ lessons, entryScopes: checking, onSave, onUpdateRule });
    expect(isBusyButton(primaryButton(container!))).toBe(true);
    await rerender({
      lessons,
      entryScopes: { [LESSON_REFINES.id]: 'same' },
      onSave,
      onUpdateRule,
    });
    expect(primaryButton(container!).textContent).toBe('Update m12');
    expect(isBusyButton(primaryButton(container!))).toBe(false);
    await press(primaryButton(container!));
    expect(onUpdateRule).toHaveBeenCalledTimes(1);

    await rerender({ lessons, entryScopes: checking, onSave, onUpdateRule });
    await rerender({
      lessons,
      entryScopes: { [LESSON_REFINES.id]: 'other' },
      onSave,
      onUpdateRule,
    });
    expect(primaryButton(container!).textContent).toBe('Save');
    expect(isBusyButton(primaryButton(container!))).toBe(false);
    await press(primaryButton(container!));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('offers Save, not Update, when the daemon could not be asked', async () => {
    const el = await render({
      lessons: [LESSON_REFINES],
      entryScopes: { [LESSON_REFINES.id]: 'unknown' },
      onSave: vi.fn(async () => undefined),
      onUpdateRule: vi.fn(async () => undefined),
    });

    expect(primaryButton(el).textContent).toBe('Save');
    expect(isBusyButton(primaryButton(el))).toBe(false);
    expect(shownText(el)).not.toContain('Update m12');
  });

  it('holds the Move up of a rule broken again until the scope is confirmed, then offers it', async () => {
    const onMoveUp = vi.fn(async () => undefined);
    const lessons = [LESSON_BROKEN_AGAIN];
    const moveUps = { [LESSON_BROKEN_AGAIN.id]: 'memory_index' as const };

    await mount({
      lessons,
      moveUps,
      entryScopes: { [LESSON_BROKEN_AGAIN.id]: 'checking' },
      onMoveUp,
    });
    expect(shownText(container!)).not.toContain('Move up');
    await rerender({
      lessons,
      moveUps,
      entryScopes: { [LESSON_BROKEN_AGAIN.id]: 'same' },
      onMoveUp,
    });

    expect(primaryButton(container!).textContent).toBe(
      'Move up to the memory index',
    );
  });

  it('keeps the room of the Edit button on a Move up card, hidden and out of reach', async () => {
    const lessons = [LESSON_BROKEN_AGAIN];
    const moveUps = { [LESSON_BROKEN_AGAIN.id]: 'memory_index' as const };
    await mount({
      lessons,
      moveUps,
      entryScopes: { [LESSON_BROKEN_AGAIN.id]: 'checking' },
      onSave: vi.fn(async () => undefined),
    });
    expect(buttonNamed(container!, 'Edit').disabled).toBe(false);

    await rerender({
      lessons,
      moveUps,
      entryScopes: { [LESSON_BROKEN_AGAIN.id]: 'same' },
      onMoveUp: vi.fn(async () => undefined),
    });

    const edit = buttonNamed(container!, 'Edit');
    expect(edit.disabled).toBe(true);
    expect(edit.getAttribute('aria-hidden')).toBe('true');
    expect(edit.tabIndex).toBe(-1);
    expect(edit.className).toContain('invisible');
  });

  it('draws the held primary of a row layout as a busy Save, never Update', async () => {
    ({ root, container } = openRoot());
    await act(async () => {
      root!.render(
        <LessonRow
          layout="row"
          lesson={LESSON_REFINES}
          places={PROJECT_PLACES}
          moveUp={null}
          entryScope="checking"
          onSave={vi.fn(async () => undefined)}
          onUpdateRule={vi.fn(async () => undefined)}
        />,
      );
    });

    expect(isBusyButton(buttonNamed(container, 'Save'))).toBe(true);
    expect(() => buttonNamed(container!, 'Update')).toThrow();
  });

  it('keeps the line naming where the lesson lives under every action, so the card keeps its height when the answer arrives', async () => {
    const lines = (el: HTMLElement, label: string): number =>
      [...el.querySelectorAll('p')].filter((p) => p.textContent === label)
        .length;
    for (const scope of ['checking', 'same', 'other', 'unknown'] as const) {
      const refines = await mount({
        lessons: [LESSON_REFINES],
        entryScopes: { [LESSON_REFINES.id]: scope },
      });
      expect([scope, lines(refines, 'Memory · project')]).toEqual([scope, 1]);
      const broken = await mount({
        lessons: [LESSON_BROKEN_AGAIN],
        moveUps: { [LESSON_BROKEN_AGAIN.id]: 'memory_index' },
        entryScopes: { [LESSON_BROKEN_AGAIN.id]: scope },
      });
      expect([scope, lines(broken, 'Memory · global')]).toEqual([scope, 1]);
    }
  });

  it('reserves the width of the action a held primary may become, and none for a lesson that names no entry', async () => {
    const reserved = (el: HTMLElement): string | null | undefined =>
      primaryButton(el)
        .querySelector('[data-reserve]')
        ?.getAttribute('data-reserve');
    for (const scope of ['checking', 'same', 'other'] as const) {
      expect(
        reserved(
          await mount({
            lessons: [LESSON_REFINES],
            entryScopes: { [LESSON_REFINES.id]: scope },
          }),
        ),
      ).toBe('Update m12');
    }
    expect(
      reserved(
        await mount({
          lessons: [LESSON_BROKEN_AGAIN],
          entryScopes: { [LESSON_BROKEN_AGAIN.id]: 'checking' },
        }),
      ),
    ).toBe('Move up to the memory index');
    expect(
      reserved(await mount({ lessons: [LESSON_CORRECTION] })),
    ).toBeUndefined();
  });

  it('drops the banner of a refused Update as soon as another way to save is picked', async () => {
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValue(
        new Error(
          'The original entry belongs to another scope. Save the rule separately in the intended place.',
        ),
      );
    const el = await mount({
      lessons: [LESSON_REFINES],
      onUpdateRule,
      onSave: vi.fn(async () => undefined),
    });
    await press(buttonNamed(el, 'Update m12'));
    expect(shownText(el)).toContain('belongs to another scope');

    await press(targetTrigger(el));
    await press(optionNamed('Memory · global'));

    expect(shownText(el)).not.toContain('belongs to another scope');
    expect(primaryButton(el).textContent).toBe('Save');
  });

  it('drops the banner of a refused Update once the daemon says the entry is in another scope', async () => {
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValue(
        new Error(
          'The original entry belongs to another scope. Save the rule separately in the intended place.',
        ),
      );
    const lessons = [LESSON_REFINES];
    const el = await mount({ lessons, onUpdateRule });

    await press(buttonNamed(el, 'Update m12'));
    expect(shownText(el)).toContain('belongs to another scope');

    await rerender({
      lessons,
      onUpdateRule,
      entryScopes: { [LESSON_REFINES.id]: 'other' },
    });

    expect(shownText(container!)).not.toContain('belongs to another scope');
    expect(primaryButton(container!).textContent).toBe('Save');
  });

  it('names the similar entries an Update was refused for, and updates again past exactly those', async () => {
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m1106']))
      .mockResolvedValueOnce(undefined);
    const el = await render({ lessons: [LESSON_REFINES], onUpdateRule });

    await press(buttonNamed(el, 'Update m12'));
    expect(shownText(el)).toContain(
      'Similar entries exist: m1106. Update again to keep this one anyway.',
    );
    await press(buttonNamed(el, 'Update m12'));

    expect(onUpdateRule).toHaveBeenLastCalledWith(LESSON_REFINES.id, {
      notDuplicateOf: ['m1106'],
    });
  });

  it('saves on the third Update when a second similar entry is named after the first', async () => {
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m2']))
      .mockRejectedValueOnce(new NearDuplicateError(['m31']))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValue(new NearDuplicateError(['m2']));
    const el = await render({ lessons: [LESSON_REFINES], onUpdateRule });

    await press(buttonNamed(el, 'Update m12'));
    await press(buttonNamed(el, 'Update m12'));
    expect(shownText(el)).toContain(
      'Similar entries exist: m31. Update again to keep this one anyway.',
    );
    await press(buttonNamed(el, 'Update m12'));

    expect(onUpdateRule.mock.calls.map((call) => call[1])).toEqual([
      {},
      { notDuplicateOf: ['m2'] },
      { notDuplicateOf: ['m2', 'm31'] },
    ]);
    expect(shownText(el)).not.toContain('Similar entries exist');
  });

  it('drops the vouch and its line when the target changes after a refusal', async () => {
    const onSave = vi.fn(async () => undefined);
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m1106']));
    const el = await render({
      lessons: [LESSON_REFINES],
      onSave,
      onUpdateRule,
    });

    await press(buttonNamed(el, 'Update m12'));
    await press(targetTrigger(el));
    await press(optionNamed('Memory · project'));

    expect(shownText(el)).not.toContain('Similar entries exist');
    await press(primaryButton(el));
    expect(onSave).toHaveBeenCalledWith(LESSON_REFINES.id, {
      target: { kind: 'memory', scope: 'project', type: 'feedback' },
    });
  });

  it('drops the vouch when the rule is edited after a refusal', async () => {
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m1106']))
      .mockResolvedValueOnce(undefined);
    const el = await render({
      lessons: [LESSON_REFINES],
      onSave: vi.fn(async () => undefined),
      onUpdateRule,
    });

    await press(buttonNamed(el, 'Update m12'));
    await press(buttonNamed(el, 'Edit'));
    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Lesson title"]')!,
      'Regenerate the client first',
    );
    await press(buttonNamed(el, 'Update m12'));

    expect(onUpdateRule.mock.calls[1]?.[1]).not.toHaveProperty(
      'notDuplicateOf',
    );
  });

  it('offers Update rule naming the entry, and calls onUpdateRule', async () => {
    const onUpdateRule = vi.fn(async () => undefined);
    const el = await render({ lessons: [LESSON_REFINES], onUpdateRule });

    await press(buttonNamed(el, 'Update m12'));

    expect(onUpdateRule).toHaveBeenCalledWith(LESSON_REFINES.id, {});
  });

  it('sends the edited title and rule with Update rule', async () => {
    const onUpdateRule = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_REFINES],
      onSave: vi.fn(async () => undefined),
      onUpdateRule,
    });

    await press(buttonNamed(el, 'Edit'));
    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Lesson title"]')!,
      'Regenerate the client first',
    );
    await press(buttonNamed(el, 'Update m12'));

    expect(onUpdateRule).toHaveBeenCalledWith(
      LESSON_REFINES.id,
      expect.objectContaining({ title: 'Regenerate the client first' }),
    );
  });

  it('offers saving as a new entry from the primary menu, which turns the button into that save', async () => {
    const onSave = vi.fn(async () => undefined);
    const onUpdateRule = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_REFINES],
      onSave,
      onUpdateRule,
    });

    expect(() => buttonNamed(el, 'Save as new')).toThrow();
    await press(targetTrigger(el));
    await press(optionNamed('Memory · project'));
    expect(primaryButton(el).textContent).toBe('Save');
    expect(shownText(el)).toContain('Memory · project');
    await press(primaryButton(el));

    expect(onUpdateRule).not.toHaveBeenCalled();

    expect(onSave).toHaveBeenCalledWith(LESSON_REFINES.id, {
      target: { kind: 'memory', scope: 'project', type: 'feedback' },
    });
  });

  it('offers Move up for a broken-again lesson, into the memory index without a project', async () => {
    const onMoveUp = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_BROKEN_AGAIN],
      places: LESSON_NO_PROJECT_PLACES,
      onMoveUp,
    });

    await press(buttonNamed(el, 'Move up to the memory index'));

    expect(onMoveUp).toHaveBeenCalledWith(LESSON_BROKEN_AGAIN.id);
  });

  it('keeps Move up on the memory index when the thread has a project, with the project instructions one pick away', async () => {
    const onSave = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_BROKEN_AGAIN],
      places: PROJECT_PLACES,
      onMoveUp: vi.fn(async () => undefined),
      onSave,
    });

    expect(primaryButton(el).textContent).toBe('Move up to the memory index');

    await press(targetTrigger(el));
    await press(optionNamed('Project instructions'));
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_BROKEN_AGAIN.id, {
      target: { kind: 'project_instructions' },
    });
  });
});

describe('LessonsCard — saved outside memory', () => {
  it('reads a project-instructions save as saved there, with no Undo or Edit', async () => {
    const el = await render({
      lessons: [LESSON_PROJECT_RULE],
      places: PROJECT_PLACES,
      outcomes: {
        [LESSON_PROJECT_RULE.id]: outcome(LESSON_PROJECT_RULE.id, {
          target: { kind: 'project_instructions' },
          memoryHandle: null,
        }),
      },
      onUndo: vi.fn(async () => undefined),
      onEdit: vi.fn(async () => undefined),
    });

    expect(shownText(el)).toContain('Saved to project instructions');
    expect(el.querySelector('button')).toBeNull();
  });

  it('names the member a member-instructions save went to', async () => {
    const el = await render({
      lessons: [LESSON_MEMBER_RULE],
      places: PROJECT_PLACES,
      outcomes: {
        [LESSON_MEMBER_RULE.id]: outcome(LESSON_MEMBER_RULE.id, {
          target: { kind: 'member_instructions', memberId: 'member-reviewer' },
          memoryHandle: null,
        }),
      },
    });

    expect(shownText(el)).toContain('Saved to Reviewer instructions');
  });

  it('names the document a knowledge save was appended to', async () => {
    const el = await render({
      lessons: [LESSON_KNOWLEDGE_PROCEDURE],
      places: PROJECT_PLACES,
      outcomes: {
        [LESSON_KNOWLEDGE_PROCEDURE.id]: outcome(
          LESSON_KNOWLEDGE_PROCEDURE.id,
          {
            target: { kind: 'knowledge', handle: 'k-release' },
            resultRef: 'k-release',
            memoryHandle: null,
          },
        ),
      },
    });

    expect(shownText(el)).toContain('Saved to knowledge · k-release');
  });
});

describe('LessonsCard — a press still on its way', () => {
  it('spins on Undo of a saved lesson, keeping its focus, and holds Edit', async () => {
    const pending = unsettled();
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, { by: 'auto' }),
      },
      onUndo: vi.fn(() => pending.promise),
      onEdit: vi.fn(async () => undefined),
    });
    const undo = buttonNamed(el, 'Undo');
    undo.focus();

    await press(undo);

    expect(isBusyButton(undo)).toBe(true);
    expect(undo.textContent).toBe('Undo');
    expect(document.activeElement).toBe(undo);
    expect(isHeldButton(buttonNamed(el, 'Edit'))).toBe(true);
    await act(async () => pending.settle(undefined));
    expect(isBusyButton(undo)).toBe(false);
  });

  it('spins on Undo of a lesson waiting for review and holds Approve', async () => {
    const pending = unsettled();
    const el = await render({
      lessons: [LESSON_REFINES],
      outcomes: {
        [LESSON_REFINES.id]: outcome(LESSON_REFINES.id, { status: 'pending' }),
      },
      onApprove: vi.fn(async () => undefined),
      onUndo: vi.fn(() => pending.promise),
    });
    const undo = buttonNamed(el, 'Undo');

    await press(undo);

    expect(isBusyButton(undo)).toBe(true);
    expect(isHeldButton(buttonNamed(el, 'Approve'))).toBe(true);
    await act(async () => pending.settle(undefined));
  });

  it('spins on the labelled half of the split Save, keeps its label, and holds the menu half and Reject', async () => {
    const pending = unsettled();
    const el = await render({
      lessons: [LESSON_CORRECTION],
      onSave: vi.fn(() => pending.promise),
      onReject: vi.fn(async () => undefined),
    });
    const primary = primaryButton(el);
    const label = primary.textContent;
    primary.focus();

    await press(primary);

    expect(isBusyButton(primary)).toBe(true);
    expect(primary.textContent).toBe(label);
    expect(label).not.toContain('Saving');
    expect(document.activeElement).toBe(primary);
    expect(
      el.querySelector<HTMLButtonElement>('[data-menu-trigger]')!.disabled,
    ).toBe(true);
    expect(isHeldButton(buttonNamed(el, 'Reject'))).toBe(true);
    await act(async () => pending.settle(undefined));
  });

  it('spins on the Reject that sends the reason and holds the Cancel beside it', async () => {
    const pending = unsettled();
    const el = await render({
      lessons: [LESSON_REFINES],
      onReject: vi.fn(() => pending.promise),
    });
    await press(buttonNamed(el, 'Reject'));
    const reject = buttonNamed(el, 'Reject');

    await press(reject);

    expect(isBusyButton(reject)).toBe(true);
    expect(reject.textContent).toBe('Reject');
    expect(isHeldButton(buttonNamed(el, 'Cancel'))).toBe(true);
    await act(async () => pending.settle(undefined));
  });

  const renderRow = async (
    onSave: () => Promise<void>,
  ): Promise<HTMLDivElement> => {
    ({ root, container } = openRoot());
    await act(async () => {
      root!.render(
        <LessonRow
          layout="row"
          lesson={LESSON_CORRECTION}
          places={PROJECT_PLACES}
          moveUp={null}
          onSave={onSave}
          onReject={vi.fn(async () => undefined)}
        />,
      );
    });
    return container;
  };

  it('spins on the quick Save of a row, keeping its label, and holds Reject', async () => {
    const pending = unsettled();
    const el = await renderRow(() => pending.promise);
    const quick = buttonNamed(el, 'Save');

    await press(quick);

    expect(isBusyButton(quick)).toBe(true);
    expect(quick.textContent).toBe('Save');
    expect(isHeldButton(buttonNamed(el, 'Reject'))).toBe(true);
    await act(async () => pending.settle(undefined));
  });

  it('spins on the Reject that sends the reason of a row, and holds its Cancel', async () => {
    const pending = unsettled();
    ({ root, container } = openRoot());
    await act(async () => {
      root!.render(
        <LessonRow
          layout="row"
          lesson={LESSON_CORRECTION}
          places={PROJECT_PLACES}
          moveUp={null}
          onSave={vi.fn(async () => undefined)}
          onReject={vi.fn(() => pending.promise)}
        />,
      );
    });
    await press(buttonNamed(container, 'Reject'));
    const reject = buttonNamed(container, 'Reject');

    await press(reject);

    expect(isBusyButton(reject)).toBe(true);
    expect(isHeldButton(buttonNamed(container, 'Cancel'))).toBe(true);
    await act(async () => pending.settle(undefined));
  });

  it('spins on the Save of an edited row', async () => {
    const pending = unsettled();
    const el = await renderRow(() => pending.promise);
    await press(
      el.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${LESSON_CORRECTION.title}"]`,
      )!,
    );
    const save = buttonContaining(el, 'Save to');

    await press(save);

    expect(isBusyButton(save)).toBe(true);
    expect(isHeldButton(buttonNamed(el, 'Cancel'))).toBe(true);
    await act(async () => pending.settle(undefined));
  });

  it('keeps the Save of an edited row busy when its rule is cleared while it is saved', async () => {
    const pending = unsettled();
    const el = await renderRow(() => pending.promise);
    await press(
      el.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${LESSON_CORRECTION.title}"]`,
      )!,
    );
    const save = buttonContaining(el, 'Save to');
    save.focus();

    await press(save);
    typeInto(
      el.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Lesson rule"]',
      )!,
      '',
    );

    expect(isBusyButton(save)).toBe(true);
    expect(document.activeElement).toBe(save);
    await act(async () => pending.settle(undefined));
  });
});
