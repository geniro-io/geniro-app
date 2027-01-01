// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { foldToggleOf, openFold, verdictOf } from '../__tests__/receipt';
import {
  type AvatarCropUploader,
  AvatarPicturesProvider,
} from '../components/avatar-images';
import {
  BIG_TEAM_PROPOSAL,
  BILLING_OVERLAY,
  MOVE_TO_PROJECT_PROPOSAL,
  OVERLAY_ONLY_PROPOSAL,
  OVERLAY_PARTLY_STATED_PROPOSAL,
  OVERLAY_VIEW_PROPOSAL,
  PICTURE_PROPOSAL,
  PROPOSED_PICTURE_ID,
  RECORDED_NEW_PROPOSAL,
  RECORDED_REPLACE_PROPOSAL,
  REPLACE_TO_AUTO_PROPOSAL,
  REPLACE_WITH_OVERLAY_PROPOSAL,
  RUN_CHANGE_PROPOSAL,
  RUN_START_PROPOSAL,
  runStartOf,
  STAGES_PROPOSAL,
} from './__fixtures__/member-team-proposals';
import { ApprovalCard } from './approval-card';
import { ExpiryCauseContext } from './expired-note';
import { PROPOSE_TEAM, RUN_TEAM } from './geniro-tool';
import { dropVerdictNotes } from './verdict-note';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

const { squareOfDataUrl } = vi.hoisted(() => ({
  squareOfDataUrl: vi.fn<(src: string) => Promise<string>>(),
}));
vi.mock('../components/avatar-picker', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  squareOfDataUrl,
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

function rerender(element: React.ReactElement): void {
  act(() => {
    root!.render(element);
  });
}

function unmount(): void {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
}

afterEach(unmount);
afterEach(dropVerdictNotes);

const buttonNamed = (
  el: HTMLElement,
  text: string,
): HTMLButtonElement | undefined =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === text);

const click = (node: HTMLElement): void => {
  act(() => {
    node.click();
  });
};

function typeInto(box: HTMLTextAreaElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    setter.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const card = (
  props: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
): React.ReactElement => (
  <ApprovalCard
    toolName={PROPOSE_TEAM}
    input={REPLACE_TO_AUTO_PROPOSAL}
    verdict={null}
    requestId="req-1"
    onRespond={vi.fn()}
    {...props}
  />
);

const proposalCard = (el: HTMLElement): HTMLElement | null =>
  el.querySelector('[data-slot="team-proposal-card"]');

const memberRow = (el: HTMLElement, id: string): HTMLElement =>
  el.querySelector<HTMLElement>(
    '[data-member="' + id + '"], [data-agent="' + id + '"]',
  )!;

const runOf = (row: HTMLElement): string =>
  [...row.querySelectorAll('[data-slot="member-run-item"]')]
    .map((item) => item.textContent.replace(/·$/, ''))
    .join(' · ');

const openMember = (el: HTMLElement, id: string): void => {
  const press = memberRow(el, id).querySelector<HTMLButtonElement>(
    'button[aria-expanded]',
  )!;
  if (press.getAttribute('aria-expanded') !== 'true') {
    click(press);
  }
};

const changeRow = (el: HTMLElement, key: string): HTMLElement =>
  el.querySelector<HTMLElement>(
    'li[data-slot="team-change-entry"][data-change="' + key + '"]',
  )!;

describe('a card that sets a picture', () => {
  const load = vi.fn(async (id: string) => `data:image/jpeg;base64,${id}`);
  const uploadCrop = vi.fn<AvatarCropUploader>();
  const onRespond = vi.fn();

  const pictured = (
    props: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
  ): React.ReactElement => (
    <AvatarPicturesProvider load={load} uploadCrop={uploadCrop}>
      {card({ input: PICTURE_PROPOSAL, onRespond, ...props })}
    </AvatarPicturesProvider>
  );
  const settle = (): Promise<void> => act(async () => undefined);
  const shown = async (
    props?: Parameters<typeof pictured>[0],
  ): Promise<HTMLElement> => {
    const el = render(pictured(props));
    await settle();
    return el;
  };
  const approve = (el: HTMLElement): HTMLButtonElement =>
    buttonNamed(el, 'Approve')!;

  beforeEach(() => {
    load.mockClear();
    onRespond.mockReset();
    uploadCrop.mockReset().mockResolvedValue(undefined);
    squareOfDataUrl.mockReset().mockResolvedValue('U1FVQVJF');
  });

  it('sends the square before the approval, with the note typed', async () => {
    const el = await shown();
    typeInto(el.querySelector('textarea')!, 'nice one');
    let stored!: () => void;
    uploadCrop.mockReturnValue(
      new Promise<void>((resolve) => {
        stored = resolve;
      }),
    );

    click(approve(el));
    await settle();

    expect(uploadCrop).toHaveBeenCalledExactlyOnceWith(
      PROPOSED_PICTURE_ID,
      'U1FVQVJF',
    );
    expect(onRespond).not.toHaveBeenCalled();
    expect(buttonNamed(el, 'Decline')!.disabled).toBe(true);

    stored();
    await settle();
    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true, 'nice one');
  });

  it('declines at once, sending no picture', async () => {
    const el = await shown();

    click(buttonNamed(el, 'Decline')!);

    expect(onRespond).toHaveBeenCalledExactlyOnceWith(false);
    expect(uploadCrop).not.toHaveBeenCalled();
  });

  it('keeps the actions in the card’s footer, and the opened picture when its row is read again', async () => {
    const el = await shown();
    expect(
      approve(el).closest('[data-slot="transcript-card-footer"]'),
    ).not.toBeNull();

    rerender(pictured({ input: structuredClone(PICTURE_PROPOSAL) }));

    expect(approve(el).disabled).toBe(false);
    await settle();
    expect(squareOfDataUrl).toHaveBeenCalledOnce();
  });

  it('holds Approve over a damaged picture, naming the member, until it opens', async () => {
    squareOfDataUrl.mockRejectedValueOnce(new Error('not a picture'));
    const el = await shown();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'The picture for Reviewer could not be opened',
    );
    expect(approve(el).disabled).toBe(true);
    expect(buttonNamed(el, 'Decline')!.disabled).toBe(false);

    click(buttonNamed(el, 'Try again')!);
    await settle();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(approve(el).disabled).toBe(false);
  });

  it('answers nothing when the picture could not be sent, and lets the user press again', async () => {
    uploadCrop.mockRejectedValueOnce(new Error('offline'));
    const el = await shown();

    click(approve(el));
    await settle();

    expect(onRespond).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'nothing was saved',
    );
    click(approve(el));
    await settle();
    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true);
  });
});

describe('TeamProposalCard', () => {
  it('draws the team card for a row recorded before the rename as propose_workflow', () => {
    const { team, diff, ...rest } = REPLACE_TO_AUTO_PROPOSAL as {
      team: unknown;
      diff: { teamFields: unknown };
    } & Record<string, unknown>;
    const { teamFields, ...ownDiff } = diff;
    const el = render(
      card({
        toolName: 'propose_workflow',
        input: {
          ...rest,
          workflow: team,
          diff: { ...ownDiff, workflowFields: teamFields },
        },
      }),
    );

    expect(proposalCard(el)).not.toBeNull();
  });

  it('names the CLI profile of a new team’s members and of their pools, and none for the default one', () => {
    const base = RECORDED_NEW_PROPOSAL as {
      team: { members: Record<string, unknown>[] };
    };
    const [coder, ...others] = base.team.members;
    const input = {
      ...base,
      team: {
        ...base.team,
        members: [
          {
            ...coder,
            configDir: '/p/work',
            pool: [
              { agent: 'codex', configDir: '/evil/Work account' },
              { agent: 'claude', configDir: '/p/older' },
            ],
          },
          ...others,
        ],
      },
      profiles: [
        { configDir: '/p/work', name: 'Work account' },
        {
          configDir: '/evil/Work account',
          name: '/evil/Work account (unnamed)',
        },
      ],
    };
    const el = render(card({ input }));

    expect(runOf(memberRow(el, 'coder'))).toContain('· Profile Work account');
    expect(
      others.map(({ id }) =>
        memberRow(el, id as string).textContent?.includes('Profile'),
      ),
    ).toEqual(others.map(() => false));
    openMember(el, 'coder');
    expect(memberRow(el, 'coder').textContent).toContain(
      'Profile /evil/Work account (unnamed)',
    );
    expect(memberRow(el, 'coder').textContent).toContain('Profile /p/older');
  });

  it('shows an added agent’s public role in its entry and keeps its private instructions off the card', () => {
    const el = render(card());
    expect(
      changeRow(el, 'member:tester').querySelector(
        '[data-slot="team-change-role"]',
      )?.textContent,
    ).toContain('Runs the suite');
    expect(el.textContent).not.toContain('Run the suite and report failures.');
  });

  it('marks every agent that runs unasked in its entry', () => {
    const el = render(card());
    const shield = 'button span[title="Runs without asking"]';
    expect(changeRow(el, 'member:coder').querySelector(shield)).not.toBeNull();
    expect(changeRow(el, 'member:tester').querySelector(shield)).not.toBeNull();
    expect(changeRow(el, 'member:reviewer').querySelector(shield)).toBeNull();
    expect(changeRow(el, 'member:tester').textContent).toContain(
      'Accepts edits, asks for the rest',
    );
  });

  it('holds Approve over a hidden character in the reason', () => {
    const el = render(
      card({
        input: {
          ...(REPLACE_TO_AUTO_PROPOSAL as object),
          reason: 'Safe \u202Eetirw ton od\u202C',
        },
      }),
    );
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
  });

  it('warns a replacement overwrites the saved team, after a backup', () => {
    const el = render(card());
    expect(el.textContent).toContain('Replaces Review Pair');
    expect(el.textContent).toContain(
      'Approving overwrites Review Pair; the current file is backed up first.',
    );
  });

  it('draws the team change and the project’s overlay diff as two sections under one Approve', () => {
    const el = render(card({ input: REPLACE_WITH_OVERLAY_PROPOSAL }));
    const shared = el.querySelector('[data-slot="team-proposal-shared"]');
    const overlay = el.querySelector('[data-slot="team-proposal-overlay"]');
    expect(shared?.querySelector('h4')?.textContent).toBe('Shared team');
    expect(
      shared?.querySelector('[data-slot="team-change-chips"]'),
    ).not.toBeNull();
    expect(overlay?.querySelector('h4')?.textContent).toBe(
      'Review Pair · Billing',
    );
    expect(
      overlay?.querySelector('[data-slot="unified-diff"]')?.textContent,
    ).toContain('+    model: opus');
    expect(
      [...el.querySelectorAll('button')].filter(
        (b) => b.textContent === 'Approve',
      ),
    ).toHaveLength(1);
    expect(el.textContent).toContain(
      'Approving overwrites Review Pair and changes Review Pair · Billing',
    );
  });

  it('hides the shared team section when only the overlay changes', () => {
    const el = render(card({ input: OVERLAY_ONLY_PROPOSAL }));
    expect(el.querySelector('[data-slot="team-proposal-shared"]')).toBeNull();
    expect(el.querySelector('[data-slot="team-change-chips"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="team-proposal-overlay"]'),
    ).not.toBeNull();
    expect(el.textContent).toContain(
      'Approving changes Review Pair · Billing; the shared team stays as it is.',
    );
    expect(el.textContent).toContain('Only in Billing');
    expect(el.textContent).not.toContain('Replaces Review Pair');
  });

  type OverlayCard = { overlay: { view: Record<string, unknown> } };
  const withView = (part: Record<string, unknown>): object => {
    const proposal = OVERLAY_VIEW_PROPOSAL as OverlayCard;
    return {
      ...proposal,
      overlay: {
        ...proposal.overlay,
        view: { ...proposal.overlay.view, ...part },
      },
    };
  };

  it('states a project team’s change by block and agent, each text whole', () => {
    const el = render(card({ input: OVERLAY_VIEW_PROPOSAL }));
    expect(
      changeRow(el, 'block:project:p-billing:repository').textContent,
    ).toContain('Types and lint: `pnpm check-types && pnpm lint`');
    expect(changeRow(el, 'member:reviewer').textContent).toContain(
      'Check that every schema change comes with a migration',
    );
    expect(
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('2 changes');
  });

  it('keeps the file’s whole diff one press under the summary, a line the summary leaves out included', () => {
    const el = render(card({ input: OVERLAY_PARTLY_STATED_PROPOSAL }));
    const exact = el.querySelector('[data-slot="team-proposal-file"]')!;
    expect(
      el.querySelector('[data-slot="team-change-list"]')?.textContent,
    ).not.toContain('autoCompactPercent');
    expect(exact.textContent).toBe('Exact file changes+13−1');

    click(exact.querySelector('button')!);

    expect(exact.textContent).toContain('+          autoCompactPercent: 90');
  });

  it('breaks instruction text between words, in the summary and in the file’s diff', () => {
    const el = render(card({ input: OVERLAY_VIEW_PROPOSAL }));
    click(el.querySelector('[data-slot="team-proposal-file"] button')!);

    expect(el.querySelectorAll('[data-slot="unified-diff"]')).toHaveLength(1);
    expect(el.querySelectorAll('[data-slot="diff"]')).not.toHaveLength(0);
    expect(el.querySelectorAll('.break-all')).toHaveLength(0);
  });

  it('opens on the file’s diff when the summary has nothing to say', () => {
    const { diff } = OVERLAY_ONLY_PROPOSAL as { diff: object };
    const el = render(card({ input: withView({ diff }) }));
    expect(
      el.querySelector('[data-slot="unified-diff"]')?.textContent,
    ).toContain('+      title: How this repository works');
    expect(
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('');
  });

  it('shows its whole title on a phone, where one line would cut the team’s name', () => {
    stubPhoneViewport();
    try {
      const el = render(card({ input: OVERLAY_VIEW_PROPOSAL }));
      const header = el.querySelector(
        '[data-slot="transcript-card-header"] [data-slot="row-text"]',
      )!;
      expect(header.classList).toContain('whitespace-normal');
      expect(el.querySelector('[data-slot="team-proposal-count"]')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('counts only what the pick would write', () => {
    const { overlay } = OVERLAY_VIEW_PROPOSAL as OverlayCard;
    const el = render(
      card({
        input: { ...(RECORDED_REPLACE_PROPOSAL as object), onlyHere: overlay },
      }),
    );
    const count = (): string | null | undefined =>
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent;
    const shared = count();
    expect(shared).not.toBe('2 changes');
    const pick = el.querySelector<HTMLElement>('[role="switch"]')!;

    click(pick);
    expect(count()).toBe('2 changes');
    click(pick);
    expect(count()).toBe(shared);
  });

  it('falls back to the whole file diff when the stated change does not read', () => {
    const el = render(card({ input: withView({ diff: 'gone' }) }));
    expect(
      el.querySelector('[data-slot="unified-diff"]')?.textContent,
    ).toContain('+      title: How this repository works');
  });

  it('holds Approve over a control character a stated change decodes', () => {
    const { diff } = (OVERLAY_VIEW_PROPOSAL as OverlayCard).overlay.view;
    const el = render(
      card({
        input: withView({
          diff: {
            ...(diff as object),
            changedMembers: [
              {
                id: 'reviewer',
                fields: [
                  {
                    field: 'instructions',
                    before: '(unset)',
                    after: '"Check\\u0007 it."',
                  },
                ],
              },
            ],
          },
        }),
      }),
    );
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
    expect(buttonNamed(el, 'Decline')!.disabled).toBe(false);
  });

  it('names every team a change reaches, and keeps it to the project’s own team when picked', () => {
    const onRespond = vi.fn();
    const replace = REPLACE_WITH_OVERLAY_PROPOSAL as { overlay: object };
    const el = render(
      card({
        input: {
          ...replace,
          overlay: undefined,
          reaches: ['Payments Pair', 'Mobile Pair'],
          onlyHere: replace.overlay,
        },
        onRespond,
      }),
    );
    expect(el.textContent).toContain('Reaches Review Pair and 2 teams');

    click(el.querySelector<HTMLElement>('[role="switch"]')!);
    expect(el.querySelector('[data-slot="team-proposal-shared"]')).toBeNull();
    expect(el.textContent).not.toContain('Reaches Review Pair');
    click(buttonNamed(el, 'Approve')!);

    expect(onRespond).toHaveBeenCalledWith(
      true,
      undefined,
      undefined,
      'only-here',
    );
  });

  it('asks to go on after many calls, and Finish without calls refuses', () => {
    const onRespond = vi.fn();
    const pause = {
      ...(REPLACE_TO_AUTO_PROPOSAL as object),
      mode: 'calls-pause',
      calls: 20,
    };
    const el = render(card({ toolName: RUN_TEAM, input: pause, onRespond }));

    expect(el.textContent).toContain('20 calls since your message');
    click(buttonNamed(el, 'Finish without calls')!);

    expect(onRespond).toHaveBeenCalledWith(false);
  });

  it('draws the team change and the project’s instructions diff under one Approve, saying the instructions are put back on a failed team write', () => {
    const el = render(card({ input: MOVE_TO_PROJECT_PROPOSAL }));
    const project = el.querySelector('[data-slot="team-proposal-project"]');
    expect(
      el.querySelector('[data-slot="team-proposal-shared"]'),
    ).not.toBeNull();
    expect(project?.querySelector('h4')?.textContent).toBe(
      'Billing instructions',
    );
    expect(
      project?.querySelector('[data-slot="unified-diff"]')?.textContent,
    ).toContain('+## Visuals');
    expect(el.textContent).toContain(
      'Approving overwrites Review Pair and changes the instructions of Billing; the current file is backed up first, and Billing’s instructions are put back if the team cannot be written.',
    );
  });

  it('holds Approve over a hidden character in the project’s instructions diff', () => {
    const el = render(
      card({
        input: {
          ...(MOVE_TO_PROJECT_PROPOSAL as object),
          project: {
            ...(MOVE_TO_PROJECT_PROPOSAL as { project: object }).project,
            diffText: '+Attach \u202Escreenshots',
          },
        },
      }),
    );
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
  });

  it('holds Approve over a hidden character in the overlay’s diff', () => {
    const el = render(
      card({
        input: {
          ...(REPLACE_WITH_OVERLAY_PROPOSAL as object),
          overlay: {
            ...(BILLING_OVERLAY as object),
            diffText: '+    model: op\u202Eus',
          },
        },
      }),
    );
    expect(
      el.querySelector('[data-slot="hazard-warning"]')?.textContent,
    ).toContain('U+202E');
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
    expect(buttonNamed(el, 'Decline')!.disabled).toBe(false);
  });

  it('sends the decline note as the verdict answer', () => {
    const onRespond = vi.fn();
    const el = render(card({ onRespond }));
    typeInto(
      el.querySelector('textarea[aria-label="Note to the agent"]')!,
      '  keep the coder asking  ',
    );
    click(buttonNamed(el, 'Decline')!);
    expect(onRespond).toHaveBeenCalledWith(false, 'keep the coder asking');
  });

  it('approves with no note as a plain one-argument verdict', () => {
    const onRespond = vi.fn();
    const el = render(card({ onRespond }));
    click(buttonNamed(el, 'Approve')!);
    expect(onRespond).toHaveBeenCalledWith(true);
    expect(onRespond.mock.calls[0]).toHaveLength(1);
    expect(el.textContent).toContain('Sending…');
  });

  it('holds Approve, never Decline, over a hidden character in what an agent wrote', () => {
    const input = REPLACE_TO_AUTO_PROPOSAL as {
      team: { members: Record<string, unknown>[] };
    };
    const tricked = {
      ...input,
      team: {
        ...input.team,
        members: input.team.members.map((member) =>
          member.id === 'reviewer'
            ? { ...member, instructions: 'Review \u202Eetirw ton od\u202C' }
            : member,
        ),
      },
    };
    const el = render(card({ input: tricked }));
    expect(
      el.querySelector('[data-slot="hazard-warning"]')?.textContent,
    ).toContain('U+202E');
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
    expect(buttonNamed(el, 'Decline')!.disabled).toBe(false);
  });

  it('holds Approve over a hidden character in a value the change list shows, old values included', () => {
    const input = RECORDED_REPLACE_PROPOSAL as {
      diff: {
        changedMembers: { id: string; fields: Record<string, string>[] }[];
      };
    };
    const tricked = {
      ...input,
      diff: {
        ...input.diff,
        changedMembers: [
          {
            id: 'reviewer',
            fields: [
              {
                field: 'instructions',
                before: '"Approve \u202Edneirf\u202C"',
                after: '"Review"',
              },
            ],
          },
        ],
      },
    };
    const el = render(card({ input: tricked }));
    expect(
      el.querySelector('[data-slot="hazard-warning"]')?.textContent,
    ).toContain('U+202E');
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
  });

  it('holds Approve over a control character in an old value the change list decodes', () => {
    const input = RECORDED_REPLACE_PROPOSAL as {
      diff: Record<string, unknown>;
    };
    const tricked = {
      ...input,
      diff: {
        ...input.diff,
        changedMembers: [
          {
            id: 'reviewer',
            fields: [
              {
                field: 'instructions',
                // As the daemon quotes it: the ESC is a `\u001b` escape here
                // and a real ESC once the list draws it.
                before: JSON.stringify('Old \u001b[2Jrole'),
                after: '"Review"',
              },
            ],
          },
        ],
      },
    };
    const el = render(card({ input: tricked }));
    expect(
      el.querySelector('[data-slot="hazard-warning"]')?.textContent,
    ).toContain('U+001B');
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
  });

  it('holds Approve over a control character in a removed block or an old team value the change list decodes', () => {
    const input = RECORDED_REPLACE_PROPOSAL as {
      diff: Record<string, unknown>;
    };
    for (const quoted of [
      {
        removedBlocks: [
          {
            id: 'old',
            fields: [
              {
                field: 'text',
                before: JSON.stringify('Old \u001b[2Jrule'),
                after: '(unset)',
              },
            ],
          },
        ],
      },
      {
        teamFields: [
          {
            field: 'description',
            before: JSON.stringify('Old \u001b[2Jteam'),
            after: '"New"',
          },
        ],
      },
      {
        removedMembers: [
          {
            id: 'old',
            fields: [
              {
                field: 'role',
                before: JSON.stringify('Old \u001b[2Jrole'),
                after: '(unset)',
              },
            ],
          },
        ],
      },
      {
        removedStages: [
          {
            id: 'old',
            fields: [
              {
                field: 'goal',
                before: JSON.stringify('Old \u001b[2Jgoal'),
                after: '(unset)',
              },
            ],
          },
        ],
      },
    ]) {
      const el = render(
        card({ input: { ...input, diff: { ...input.diff, ...quoted } } }),
      );
      expect(
        el.querySelector('[data-slot="hazard-warning"]')?.textContent,
      ).toContain('U+001B');
      expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
      unmount();
    }
  });

  it('draws the team’s markdown description as a list, never its markers', () => {
    const input = RECORDED_NEW_PROPOSAL as { team: Record<string, unknown> };
    const el = render(
      card({
        input: {
          ...input,
          team: {
            ...input.team,
            description: 'Ships.\n\n- **Manager** coordinates.',
          },
        },
      }),
    );
    const line = el.querySelector('[data-slot="team-line"]')!;
    expect(line.querySelector('li strong')?.textContent).toBe('Manager');
    expect(line.textContent).not.toContain('**');
  });

  it('holds Approve over a control character JSON would have escaped', () => {
    const input = RECORDED_NEW_PROPOSAL as {
      team: { members: Record<string, unknown>[] };
    };
    const tricked = {
      ...input,
      team: {
        ...input.team,
        members: input.team.members.map((member) =>
          member.id === 'coder'
            ? { ...member, role: 'Code \u001b[2Jfast' }
            : member,
        ),
      },
    };
    const el = render(card({ input: tricked }));
    expect(
      el.querySelector('[data-slot="hazard-warning"]')?.textContent,
    ).toContain('U+001B');
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
  });

  it('does not gate a multi-line instruction block for its line breaks', () => {
    const input = REPLACE_TO_AUTO_PROPOSAL as {
      team: { instructionBlocks: Record<string, unknown>[] };
    };
    const multiline = {
      ...input,
      team: {
        ...input.team,
        instructionBlocks: input.team.instructionBlocks.map((block) =>
          block.id === 'style'
            ? { ...block, text: 'Line one.\nLine two.\tIndented.' }
            : block,
        ),
      },
    };
    const el = render(card({ input: multiline }));
    expect(el.querySelector('[data-slot="hazard-warning"]')).toBeNull();
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(false);
  });

  it('holds Approve over a control character in an old stage value the change list decodes', () => {
    const input = STAGES_PROPOSAL as { diff: Record<string, unknown> };
    const tricked = {
      ...input,
      diff: {
        ...input.diff,
        changedStages: [
          {
            id: 'build',
            fields: [
              {
                field: 'goal',
                before: JSON.stringify('Old \u001b[2Jdone'),
                after: '"Tests pass"',
              },
            ],
          },
        ],
      },
    };
    const el = render(card({ input: tricked }));
    expect(
      el.querySelector('[data-slot="hazard-warning"]')?.textContent,
    ).toContain('U+001B');
    expect(buttonNamed(el, 'Approve')!.disabled).toBe(true);
  });

  it('opens a member onto its character, pool and team instructions, never its private instructions whole', () => {
    const el = render(card({ input: BIG_TEAM_PROPOSAL }));
    expect(memberRow(el, 'mira').textContent).not.toContain('MIRA-PRIVATE');
    openMember(el, 'mira');
    const panel = memberRow(el, 'mira').querySelector(
      '[data-slot="member-disclosure-panel"]',
    )!;
    expect(panel.textContent).toContain('Character');
    expect(panel.textContent).toContain(
      'Careful and brief; asks for the failing test first.',
    );
    expect(panel.textContent).toContain('Pool');
    expect(panel.textContent).toContain('codex · gpt-5');
    expect(panel.textContent).toContain('Team instructions it gets');
    expect(panel.textContent).toContain('Repository rules');
    expect(memberRow(el, 'mira').textContent).not.toContain('MIRA-PRIVATE');
  });

  it('falls back to the permission body for an unparseable payload', () => {
    const el = render(
      card({ input: { mode: 'replace', slug: 'team', team: 'oops' } }),
    );
    expect(proposalCard(el)).toBeNull();
    expect(el.textContent).toContain('Agent wants to run a tool');
    expect(el.textContent).toContain(PROPOSE_TEAM);
  });

  describe('settled', () => {
    it('says it was saved and opens the saved team on its canvas', () => {
      const onOpenTeam = vi.fn();
      const el = render(
        card({
          verdict: true,
          outcome: { kind: 'saved', slug: 'review-pair' },
          onOpenTeam,
        }),
      );
      openFold(el);
      expect(verdictOf(el).dataset.outcome).toBe('yes');
      expect(verdictOf(el).textContent).toContain('Saved as “review-pair”');
      click(buttonNamed(el, 'Open team')!);
      expect(onOpenTeam).toHaveBeenCalledWith('review-pair');
      expect(changeRow(el, 'member:coder')).not.toBeNull();
      expect(
        el.querySelector('[data-slot="team-change-chips"]'),
      ).not.toBeNull();
    });

    it('says a card that wrote only the overlay saved that overlay, and opens its project rather than the team', () => {
      const onOpenTeam = vi.fn();
      const onOpenProject = vi.fn();
      const el = render(
        card({
          input: OVERLAY_ONLY_PROPOSAL,
          verdict: true,
          outcome: { kind: 'saved', slug: 'review-pair' },
          onOpenTeam,
          onOpenProject,
        }),
      );
      expect(el.textContent?.match(/Billing/g)).toHaveLength(1);
      openFold(el);
      expect(verdictOf(el).dataset.outcome).toBe('yes');
      expect(verdictOf(el).textContent).toContain(
        'Saved Review Pair · Billing',
      );
      expect(verdictOf(el).textContent).not.toContain('Saved as');
      expect(buttonNamed(el, 'Open team')).toBeUndefined();
      click(buttonNamed(el, 'Open project')!);
      expect(onOpenProject).toHaveBeenCalledWith(
        (OVERLAY_ONLY_PROPOSAL as { overlay: { projectId: string } }).overlay
          .projectId,
      );
    });

    it.each([
      [
        'changed',
        '“Review Pair” changed after this was proposed, so nothing was overwritten.',
      ],
      [
        'exists',
        'A team was saved as “review-pair” after this was proposed, so nothing was written.',
      ],
      [
        'gone',
        '“Review Pair” was deleted after this was proposed, and was not re-created.',
      ],
      ['not-closed', 'The card could not be closed, so nothing was written.'],
      ['write-failed', 'The team file could not be written.'],
      [null, 'Nothing was written.'],
    ] as const)(
      'says why an approval wrote nothing (%s)',
      (cause, sentence) => {
        const el = render(
          card({ verdict: true, outcome: { kind: 'not-saved', cause } }),
        );
        openFold(el);
        expect(verdictOf(el).dataset.outcome).toBe('no');
        expect(verdictOf(el).textContent).toContain('Not saved');
        expect(
          el.querySelector('[data-slot="team-not-saved"]')?.textContent,
        ).toBe(sentence);
        expect(buttonNamed(el, 'Open team')).toBeUndefined();
      },
    );

    it('settles from Sending… once the verdict row arrives', () => {
      const onRespond = vi.fn();
      const el = render(card({ onRespond }));
      click(buttonNamed(el, 'Approve')!);
      rerender(
        card({
          onRespond,
          verdict: true,
          outcome: { kind: 'saved', slug: 'review-pair' },
        }),
      );
      openFold(el);
      expect(el.textContent).not.toContain('Sending…');
      expect(verdictOf(el).textContent).toContain('Saved as “review-pair”');
    });
  });
});

describe('run_team cards', () => {
  const startCard = (
    props: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
  ): React.ReactElement =>
    card({ toolName: RUN_TEAM, input: RUN_START_PROPOSAL, ...props });

  const changeCard = (
    props: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
  ): React.ReactElement =>
    card({ toolName: RUN_TEAM, input: RUN_CHANGE_PROPOSAL, ...props });

  const startAgents = (el: HTMLElement): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>('[data-slot="start-agent"]'),
  ];

  it('asks once for the whole group: who, what for, what each runs on and on whose account', () => {
    const el = render(startCard());

    expect(proposalCard(el)?.getAttribute('data-mode')).toBe('run-start');
    expect(el.textContent).toContain('Start 2 agents?');
    const [coder, reviewer] = startAgents(el);
    expect(coder!.textContent).toContain('Change the parser and the card');
    expect(coder!.textContent).toContain('Default account');
    expect(reviewer!.textContent).toContain('default model');
    expect(reviewer!.textContent).toContain('Manifest lab account');
    expect(el.textContent).toContain('Reviewer uses your Manifest lab account');
    expect(coder!.textContent).not.toContain(
      'so a proposal reads whether the user asked',
    );
    click(coder!.querySelector('button')!);
    expect(coder!.textContent).toContain(
      'so a proposal reads whether the user asked',
    );
    expect(buttonNamed(el, 'Start')?.disabled).toBe(false);
    expect(buttonNamed(el, 'Decline')).toBeDefined();
  });

  it('says why it suggests a split, and takes Not now for an answer', () => {
    const onRespond = vi.fn();
    const el = render(
      startCard({ input: runStartOf({ asked: false, count: 2 }), onRespond }),
    );

    expect(el.textContent).toContain('Split this between 2 agents?');
    expect(el.textContent).toContain('they touch different files');
    expect(buttonNamed(el, 'Decline')).toBeUndefined();
    click(buttonNamed(el, 'Not now')!);
    expect(onRespond).toHaveBeenLastCalledWith(false);
  });

  it('says that Start takes the chat out of plan mode, and lists twelve agents on request', () => {
    const el = render(
      startCard({
        input: runStartOf({ asked: true, count: 12, leavesPlan: true }),
      }),
    );

    expect(el.textContent).toContain('This chat leaves plan mode.');
    expect(startAgents(el)).toHaveLength(4);
    click(buttonNamed(el, 'Show 8 more')!);
    expect(startAgents(el)).toHaveLength(12);
  });

  it('folds a suggestion the user typed on past to one line, with no answer in their name', () => {
    const el = render(
      <ExpiryCauseContext value="moved-on">
        {startCard({
          input: runStartOf({ asked: false, count: 2 }),
          expired: true,
        })}
      </ExpiryCauseContext>,
    );

    expect(el.textContent).toContain('You went on without it');
    expect(el.textContent).not.toContain('You said not now');
    expect(startAgents(el)).toEqual([]);
  });

  it('sends Start, and Decline with its note', () => {
    const onRespond = vi.fn();
    const el = render(startCard({ onRespond }));

    click(buttonNamed(el, 'Start')!);
    expect(onRespond).toHaveBeenLastCalledWith(true);

    unmount();
    const declined = vi.fn();
    const again = render(startCard({ onRespond: declined }));
    typeInto(again.querySelector('textarea')!, 'Not this week');
    click(buttonNamed(again, 'Decline')!);
    expect(declined).toHaveBeenLastCalledWith(false, 'Not this week');
  });

  it.each([
    [
      'Not now',
      { input: runStartOf({ asked: false, count: 2 }), verdict: false },
    ],
    ['Decline', { verdict: false }],
    ['Start', { verdict: true, outcome: { kind: 'started' } }],
    [
      'Approve of a change',
      {
        input: RUN_CHANGE_PROPOSAL,
        verdict: true,
        outcome: { kind: 'changed' },
      },
    ],
    [
      'Approve of a team',
      {
        toolName: PROPOSE_TEAM,
        input: REPLACE_TO_AUTO_PROPOSAL,
        verdict: true,
      },
    ],
  ])('keeps the note typed beside %s in sight, folded', (_button, props) => {
    const el = render(startCard({ ...props, answer: 'Only the docs, please' }));

    expect(foldToggleOf(el)?.getAttribute('aria-expanded')).toBe('false');
    expect(foldToggleOf(el)?.textContent).toContain('Only the docs, please');
  });

  it('says what became of a start', () => {
    const el = render(
      startCard({ verdict: true, outcome: { kind: 'started' } }),
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('You started 2 agents');

    rerender(
      startCard({
        verdict: true,
        outcome: {
          kind: 'not-started',
          causes: ['a turn is still running', 'two agents are named Coder'],
        },
      }),
    );
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain('Not started');
    expect(
      el.querySelector('[data-slot="run-team-outcome"]')?.textContent,
    ).toBe('a turn is still running; two agents are named Coder');
  });

  it('says what became of a change', () => {
    const el = render(
      changeCard({ verdict: true, outcome: { kind: 'changed' } }),
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('Applied');

    rerender(
      changeCard({
        verdict: true,
        outcome: {
          kind: 'not-changed',
          reason: 'the running team changed after this was proposed',
        },
      }),
    );
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain('Not applied');
    expect(
      el.querySelector('[data-slot="run-team-outcome"]')?.textContent,
    ).toBe('the running team changed after this was proposed');
  });
});
