// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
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
});

describe('LessonsCard — on a phone', () => {
  const WIDENS = 'max-sm:[&_[data-slot=button]]:min-w-touch';
  const widens = (button: Element): boolean => {
    for (let el = button.parentElement; el !== null; el = el.parentElement) {
      if (el.classList.contains(WIDENS)) {
        return true;
      }
    }
    return false;
  };

  it('gives every action of a waiting and of a saved lesson a press at least 44px wide', async () => {
    const waiting = await render({
      lessons: [LESSON_CORRECTION],
      onSave: vi.fn(),
    });
    expect(
      [
        primaryButton(waiting),
        targetTrigger(waiting),
        buttonNamed(waiting, 'Edit'),
        buttonNamed(waiting, 'Reject'),
      ].map(widens),
    ).toEqual([true, true, true, true]);

    const saved = await render({
      lessons: [LESSON_CORRECTION, LESSON_REFINES],
      outcomes: { [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id) },
      onUndo: vi.fn(),
      onEdit: vi.fn(),
    });
    expect(widens(buttonNamed(saved, 'Undo'))).toBe(true);
  });

  it('draws the Why fold as a row 44px tall', async () => {
    const el = await render({ lessons: [LESSON_CORRECTION] });
    expect(buttonContaining(el, 'Why · message').className).toContain(
      'max-sm:min-h-touch',
    );
  });
});

describe('LessonsCard — a lesson with a title longer than 120 characters', () => {
  const title = `WHEN ${'a'.repeat(138)}`;

  it('shows the whole title on the thread row, and Edit opens it in a field with no HTML length limit', async () => {
    const el = await render({
      lessons: [{ ...LESSON_CORRECTION, title }],
      onSave: async () => undefined,
    });

    expect(el.textContent).toContain(title);

    await press(buttonNamed(el, 'Edit'));
    const field = el.querySelector<HTMLInputElement>(
      'input[aria-label="Lesson title"]',
    )!;
    expect(field.value).toBe(title);
    expect(field.getAttribute('maxlength')).toBeNull();
  });

  it('shows a saved lesson’s whole title on the thread row too', async () => {
    const el = await render({
      lessons: [{ ...LESSON_CORRECTION, title }],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, {
          by: 'auto',
          title,
        }),
      },
    });

    expect(el.textContent).toContain(title);
  });
});

describe('LessonsCard — a lesson saved to memory', () => {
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
    expect(shownText(el)).toContain('Saved to memory · this project');
    expect(shownText(el)).not.toContain('Only when searched');
  });

  it('saves a rule-only edit of a 153-character title with emoji, and takes 160 characters but not 161', async () => {
    const onEdit = vi.fn(async () => undefined);
    const long = `${'a'.repeat(143)}${'🧪'.repeat(10)}`;
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: {
        [LESSON_CORRECTION.id]: outcome(LESSON_CORRECTION.id, {
          by: 'auto',
          title: long,
        }),
      },
      onEdit,
    });

    await press(buttonNamed(el, 'Edit'));
    const title = el.querySelector<HTMLInputElement>(
      'input[aria-label="Lesson title"]',
    )!;
    expect(title.getAttribute('maxlength')).toBeNull();
    typeInto(title, `${'a'.repeat(160)}🧪`);
    expect(isHeldButton(buttonNamed(el, 'Save'))).toBe(true);
    expect(el.textContent).toContain('161 / 160 characters');
    typeInto(title, `${'a'.repeat(159)}🧪`);
    expect(isHeldButton(buttonNamed(el, 'Save'))).toBe(false);
    typeInto(title, long);
    typeInto(
      el.querySelector<HTMLTextAreaElement>('[data-slot="textarea"]')!,
      'Run pnpm test.',
    );
    await press(buttonNamed(el, 'Save'));

    expect(onEdit).toHaveBeenCalledWith(LESSON_CORRECTION.id, {
      title: long,
      rule: 'Run pnpm test.',
    });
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
      'Similar notes exist: m1106. Save again to keep this one anyway.',
    );
    await press(buttonNamed(el, 'Save'));

    expect(onEdit).toHaveBeenLastCalledWith(LESSON_CORRECTION.id, {
      title: LESSON_CORRECTION.title,
      rule: LESSON_CORRECTION.rule,
      notDuplicateOf: ['m1106'],
    });
    expect(shownText(el)).toContain('Saved to memory · this project');
  });
});

describe('LessonsCard — the footer', () => {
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

describe('LessonsCard — the target a waiting lesson goes to', () => {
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
      'Proposed for Project instructions, which is unavailable: this chat belongs to no project.',
    );
    await press(targetTrigger(el));
    expect(
      (optionNamed('Project instructions') as HTMLButtonElement).disabled,
    ).toBe(true);
    await press(optionNamed('Memory · every chat'));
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
      'Similar notes exist: m30, m31. Save again to keep this one anyway.',
    );

    await press(primaryButton(el));
    expect(onSave.mock.calls[1]?.[1]).toMatchObject({
      notDuplicateOf: ['m30', 'm31'],
    });
    expect(shownText(el)).toContain(
      'Similar notes exist: m40. Save again to keep this one anyway.',
    );

    await press(primaryButton(el));
    expect(onSave.mock.calls[2]?.[1]).toMatchObject({
      notDuplicateOf: ['m30', 'm31', 'm40'],
    });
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
    expect(shownText(el)).not.toContain('new chats’ memory');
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
    expect(shownText(container!)).not.toContain('new chats’ memory');
    await rerender({
      lessons,
      moveUps,
      entryScopes: { [LESSON_BROKEN_AGAIN.id]: 'same' },
      onMoveUp,
    });

    expect(primaryButton(container!).textContent).toBe(
      'Put it in new chats’ memory',
    );
  });

  it('names the similar entries an Update was refused for, and updates again past exactly those', async () => {
    const onUpdateRule = vi
      .fn<NonNullable<LessonsCardProps['onUpdateRule']>>()
      .mockRejectedValueOnce(new NearDuplicateError(['m1106']))
      .mockResolvedValueOnce(undefined);
    const el = await render({ lessons: [LESSON_REFINES], onUpdateRule });

    await press(buttonNamed(el, 'Update m12'));
    expect(shownText(el)).toContain(
      'Similar notes exist: m1106. Update again to keep this one anyway.',
    );
    await press(buttonNamed(el, 'Update m12'));

    expect(onUpdateRule).toHaveBeenLastCalledWith(LESSON_REFINES.id, {
      notDuplicateOf: ['m1106'],
    });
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
    await press(optionNamed('Memory · this project'));

    expect(shownText(el)).not.toContain('Similar notes exist');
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
    await press(optionNamed('Memory · this project'));
    expect(primaryButton(el).textContent).toBe('Save');
    expect(shownText(el)).toContain('Memory · this project');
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

    await press(buttonNamed(el, 'Put it in new chats’ memory'));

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

    expect(primaryButton(el).textContent).toBe('Put it in new chats’ memory');

    await press(targetTrigger(el));
    await press(optionNamed('Project instructions'));
    await press(primaryButton(el));

    expect(onSave).toHaveBeenCalledWith(LESSON_BROKEN_AGAIN.id, {
      target: { kind: 'project_instructions' },
    });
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
});
