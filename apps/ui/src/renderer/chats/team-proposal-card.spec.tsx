// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RECORDED_NEW_PROPOSAL as LEGACY_NEW_PROPOSAL,
  REPLACE_TO_AUTO_PROPOSAL as LEGACY_REPLACE_TO_AUTO_PROPOSAL,
} from '../__fixtures__/team-proposals';
import { mountRoots } from '../__tests__/mount-into-document';
import { openFold, pressFold, verdictOf } from '../__tests__/receipt';
import {
  type AvatarCropUploader,
  AvatarPicturesProvider,
} from '../components/avatar-images';
import {
  BIG_TEAM_CHANGE,
  BIG_TEAM_PROPOSAL,
  BILLING_OVERLAY,
  MOVE_TO_PROJECT_PROPOSAL,
  NEW_PICTURED_ON_PROFILE_PROPOSAL,
  NEW_PICTURED_PROPOSAL,
  OVERLAY_ONLY_PROPOSAL,
  PICTURE_AND_PROFILE_PROPOSAL,
  PICTURE_PROPOSAL,
  PROPOSED_PICTURE_ID,
  RECORDED_NEW_PROPOSAL,
  RECORDED_REPLACE_PROPOSAL,
  REPLACE_TO_AUTO_PROPOSAL,
  REPLACE_WITH_OVERLAY_PROPOSAL,
  RUN_CHANGE_PROPOSAL,
  RUN_START_PROPOSAL,
  STAGES_PROPOSAL,
} from './__fixtures__/member-team-proposals';
import { ApprovalCard } from './approval-card';
import { PROPOSE_TEAM, RUN_TEAM } from './geniro-tool';
import { QueuedMessagesContext } from './queued-messages-context';
import { formatClockTime } from './relative-time';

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
    .map((item) => item.textContent!.replace(/·$/, ''))
    .join(' · ');

const openMember = (el: HTMLElement, id: string): void => {
  const press = memberRow(el, id).querySelector<HTMLButtonElement>(
    'button[aria-expanded]',
  )!;
  if (press.getAttribute('aria-expanded') !== 'true') {
    click(press);
  }
};

const chipKeys = (el: HTMLElement): string[] =>
  [
    ...el.querySelectorAll<HTMLButtonElement>(
      '[data-slot="team-change-chips"] button[data-change]',
    ),
  ].map((chip) => chip.dataset.change!);

const chipOf = (el: HTMLElement, key: string): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>(
    '[data-slot="team-change-chips"] button[data-change="' + key + '"]',
  );

const changeRow = (el: HTMLElement, key: string): HTMLElement =>
  el.querySelector<HTMLElement>(
    'li[data-slot="team-change-entry"][data-change="' + key + '"]',
  )!;

const blockRow = (el: HTMLElement, id: string): HTMLElement =>
  el.querySelector<HTMLElement>('li[data-block="' + id + '"]')!;

const foldOf = (el: HTMLElement, section: string): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>(
    '[data-slot="' + section + '"] button[data-slot="show-all"]',
  );

describe('a card that sets a picture', () => {
  const SAVED_ID = `${'d'.repeat(64)}.png`;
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
  const portraitSrc = (el: HTMLElement): string | null | undefined =>
    el
      .querySelector('[data-slot="team-proposed-portrait"] img')
      ?.getAttribute('src');

  beforeEach(() => {
    load.mockClear();
    onRespond.mockReset();
    uploadCrop.mockReset().mockResolvedValue(undefined);
    squareOfDataUrl.mockReset().mockResolvedValue('U1FVQVJF');
  });

  it('shows the portrait beside the member and what it replaces', async () => {
    const el = await shown();
    const entry = changeRow(el, 'member:reviewer');

    expect(portraitSrc(entry)).toBe(
      `data:image/jpeg;base64,${PROPOSED_PICTURE_ID}`,
    );
    expect(entry.textContent).toContain('🌌');
    expect(entry.textContent).toContain('a picture');
  });

  it('shows the portrait in the member’s row of a new team', async () => {
    const el = await shown({ input: NEW_PICTURED_PROPOSAL });

    expect(portraitSrc(memberRow(el, 'reviewer'))).toContain(
      PROPOSED_PICTURE_ID,
    );
    expect(portraitSrc(memberRow(el, 'coder'))).toBeUndefined();
  });

  it('shows the portrait and the named profile together, in a change and in a new team', async () => {
    const changed = await shown({ input: PICTURE_AND_PROFILE_PROPOSAL });
    const entry = changeRow(changed, 'member:reviewer');
    expect(portraitSrc(entry)).toContain(PROPOSED_PICTURE_ID);
    expect(entry.textContent).toContain('Profile: default → Work account');

    const created = await shown({ input: NEW_PICTURED_ON_PROFILE_PROPOSAL });
    const row = memberRow(created, 'reviewer');
    expect(portraitSrc(row)).toContain(PROPOSED_PICTURE_ID);
    expect(runOf(row)).toContain('· Profile Work account');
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

  it('draws the saved picture once approved, and says why when none was saved', async () => {
    const el = await shown({
      verdict: true,
      outcome: {
        kind: 'saved',
        slug: 'review-pair',
        pictures: { [PROPOSED_PICTURE_ID]: SAVED_ID },
      },
    });
    openFold(el);
    await settle();
    expect(portraitSrc(el)).toContain(SAVED_ID);
    expect(squareOfDataUrl).not.toHaveBeenCalled();

    rerender(
      pictured({
        verdict: true,
        outcome: { kind: 'not-saved', cause: 'picture' },
      }),
    );
    expect(
      el.querySelector('[data-slot="team-not-saved"]')?.textContent,
    ).toContain('picture could not be prepared');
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

  it('draws a card raised while teams were node graphs as members', () => {
    const created = render(card({ input: LEGACY_NEW_PROPOSAL }));
    expect(proposalCard(created)).not.toBeNull();
    expect(created.textContent).toContain('Agent proposes a new team');
    expect(
      created.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toContain('2 members');
    expect(
      created.querySelector('[data-member="coder"]')?.textContent,
    ).toContain('first message');
    unmount();

    const el = render(card({ input: LEGACY_REPLACE_TO_AUTO_PROPOSAL }));
    expect(el.textContent).toContain('Agent proposes a change to Review Pair');
    expect(changeRow(el, 'member:coder').textContent).toContain(
      'Approval: Asks first → Runs without asking',
    );
    expect(chipKeys(el)[0]).toBe('member:tester');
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

  it('names the profile a change puts an agent on, and the one an added agent brings', () => {
    const base = REPLACE_TO_AUTO_PROPOSAL as {
      team: { members: Record<string, unknown>[] };
      diff: object;
    };
    const el = render(
      card({
        input: {
          ...base,
          team: {
            ...base.team,
            members: base.team.members.map((entry) =>
              entry.id === 'tester'
                ? { ...entry, configDir: '/p/work' }
                : entry,
            ),
          },
          diff: {
            ...base.diff,
            changedMembers: [
              {
                id: 'reviewer',
                fields: [
                  {
                    field: 'configDir',
                    before: '(unset)',
                    after: '"/p/work"',
                  },
                  {
                    field: 'pool',
                    before: '(unset)',
                    after: '[{"agent":"claude","configDir":"/p/work"}]',
                  },
                ],
              },
            ],
          },
          profiles: [{ configDir: '/p/work', name: 'Work account' }],
        },
      }),
    );

    expect(changeRow(el, 'member:reviewer').textContent).toContain(
      'Profile: default → Work account',
    );
    expect(changeRow(el, 'member:reviewer').textContent).toMatch(
      /Pool: not set → [^·]+ · Profile Work account/,
    );
    expect(changeRow(el, 'member:tester').textContent).toContain(
      'Profile Work account',
    );
    expect(el.textContent).not.toContain('/p/work');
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

  it('lists approval → auto changes first in the diff', () => {
    const el = render(card());
    const chips = [
      ...el.querySelectorAll<HTMLButtonElement>(
        '[data-slot="team-change-chips"] button[data-change]',
      ),
    ];
    expect(chips.length).toBeGreaterThan(2);
    expect(chips.slice(0, 2).map((chip) => chip.dataset.change)).toEqual([
      'member:tester',
      'member:coder',
    ]);
    expect(
      chips.slice(0, 2).every((chip) => chip.dataset.toAuto === 'true'),
    ).toBe(true);
    expect(
      chips.slice(2).every((chip) => chip.dataset.toAuto === undefined),
    ).toBe(true);
    expect(changeRow(el, 'member:coder').textContent).toContain(
      'Approval: Asks first → Runs without asking',
    );
  });

  it('marks an added instruction block New, with its title and whom it addresses', () => {
    const el = render(card());
    const block = changeRow(el, 'block:style');
    expect(block.textContent).toContain('Style');
    expect(block.querySelector('[data-slot="change-tag"]')?.textContent).toBe(
      'New',
    );
    expect(
      block.querySelector('[data-slot="team-change-audience"] .sr-only')
        ?.textContent,
    ).toBe('Coder');
  });

  it('shows what an added instruction block says', () => {
    const el = render(card());
    expect(changeRow(el, 'block:style').textContent).toContain(
      'Follow the repository conventions in AGENTS.md.',
    );
  });

  it('draws a long added block text whole as its new side, and a long removed one as its old side', () => {
    const input = REPLACE_TO_AUTO_PROPOSAL as {
      team: { instructionBlocks: Record<string, unknown>[] };
      diff: Record<string, unknown>;
    };
    const text =
      'Read the whole diff before review.\n' +
      'Name every file and line. '.repeat(4);
    const old =
      'Merge only green pull requests. ' + 'Never skip the checks. '.repeat(4);
    const el = render(
      card({
        input: {
          ...input,
          team: {
            ...input.team,
            instructionBlocks: input.team.instructionBlocks.map((block) =>
              block.id === 'style' ? { ...block, text } : block,
            ),
          },
          diff: {
            ...input.diff,
            removedBlocks: [
              {
                id: 'merge',
                fields: [
                  {
                    field: 'text',
                    before: JSON.stringify(old),
                    after: '(unset)',
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    const added = changeRow(el, 'block:style').textContent ?? '';
    for (const line of text.split('\n')) {
      expect(added).toContain(line);
    }
    expect(changeRow(el, 'block:merge').textContent).toContain(old);
  });

  it('marks an added agent New, on a card recorded before removed entries were quoted too', () => {
    const el = render(card({ input: LEGACY_REPLACE_TO_AUTO_PROPOSAL }));
    expect(changeRow(el, 'member:tester').textContent).toContain('Tester');
    expect(
      changeRow(el, 'member:tester').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('New');
  });

  it('shows a removed instruction block struck through and a team field’s old and new value', () => {
    const input = REPLACE_TO_AUTO_PROPOSAL as { diff: Record<string, unknown> };
    const el = render(
      card({
        input: {
          ...input,
          diff: {
            ...input.diff,
            teamFields: [
              {
                field: 'description',
                before: '"A coder and a reviewer."',
                after: '"A coder, a tester and a reviewer."',
              },
            ],
            removedBlocks: [
              {
                id: 'scope',
                fields: [
                  { field: 'title', before: '"Scope"', after: '(unset)' },
                  {
                    field: 'text',
                    before: '"Touch only the files the task names."',
                    after: '(unset)',
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(
      changeRow(el, 'block:scope').querySelector('span.line-through')
        ?.textContent,
    ).toBe('Scope');
    expect(el.querySelector('[data-slot="team-line"]')?.textContent).toContain(
      'Description: A coder and a reviewer. → A coder, a tester and a reviewer.',
    );
  });

  it('shows what a removed instruction block said', () => {
    const input = REPLACE_TO_AUTO_PROPOSAL as { diff: Record<string, unknown> };
    const el = render(
      card({
        input: {
          ...input,
          diff: {
            ...input.diff,
            removedBlocks: [
              {
                id: 'scope',
                fields: [
                  { field: 'title', before: '"Scope"', after: '(unset)' },
                  {
                    field: 'text',
                    before: '"Touch only the files the task names."',
                    after: '(unset)',
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(changeRow(el, 'block:scope').textContent).toContain(
      'Touch only the files the task names.',
    );
  });

  it('marks a removed instruction block Removed, its name struck through', () => {
    const el = render(
      card({
        input: {
          ...(REPLACE_TO_AUTO_PROPOSAL as object),
          diff: {
            ...(REPLACE_TO_AUTO_PROPOSAL as { diff: object }).diff,
            removedBlocks: [
              {
                id: 'scope',
                fields: [
                  { field: 'title', before: '"Scope"', after: '(unset)' },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(
      changeRow(el, 'block:scope').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('Removed');
    expect(
      changeRow(el, 'block:scope').querySelector('span.line-through')
        ?.textContent,
    ).toBe('Scope');
  });

  it('says what a new team is, with no diff and no overwrite warning', () => {
    const el = render(card({ input: RECORDED_NEW_PROPOSAL }));
    expect(el.textContent).toContain('Review Pair');
    expect(el.textContent).toContain('New');
    expect(
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('2 members');
    expect(el.querySelector('[data-slot="team-change-chips"]')).toBeNull();
    expect(el.textContent).not.toContain('Approving overwrites');
  });

  it('says what the change does and why', () => {
    const el = render(card());
    expect(el.textContent).toContain(
      'Add a tester between the coder and the reviewer; the coder now runs without asking.',
    );
    expect(
      el.querySelector('[data-slot="team-proposal-reason"]')?.textContent,
    ).toBe(
      'Why · The user asked for tests before review.\nThe coder waited on every edit, so it now runs unattended.',
    );
  });

  it('draws no reason line for a proposal that gave none', () => {
    const el = render(card({ input: RECORDED_NEW_PROPOSAL }));
    expect(el.querySelector('[data-slot="team-proposal-reason"]')).toBeNull();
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
    expect(overlay?.querySelector('h4')?.textContent).toBe('Billing overlay');
    expect(
      overlay?.querySelector('[data-slot="unified-diff"]')?.textContent,
    ).toContain('+    model: opus');
    expect(
      [...el.querySelectorAll('button')].filter(
        (b) => b.textContent === 'Approve',
      ),
    ).toHaveLength(1);
    expect(el.textContent).toContain(
      'Approving overwrites Review Pair and changes Billing’s overlay of it',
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
      'Approving changes Billing’s overlay of Review Pair; the shared team stays as it is.',
    );
    expect(el.textContent).toContain('Review Pair stays as it is');
    expect(el.textContent).not.toContain('Replaces Review Pair');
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

  it('draws no overlay section and no section titles for a card without an overlay', () => {
    const el = render(card());
    expect(el.querySelector('[data-slot="team-proposal-overlay"]')).toBeNull();
    expect(el.querySelector('[data-slot="team-proposal-shared"]')).toBeNull();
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

  it('draws each stage change as its own entry: added, changed and removed', () => {
    const el = render(card({ input: STAGES_PROPOSAL }));
    expect(el.querySelector('[data-slot="team-proposal-stages"]')).toBeNull();
    expect(
      changeRow(el, 'stage:review').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('New');
    expect(
      changeRow(el, 'stage:ship').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('Removed');
    expect(
      changeRow(el, 'stage:ship').querySelector('span.line-through')
        ?.textContent,
    ).toBe('Ship');
    expect(changeRow(el, 'stage:build').textContent).toContain(
      'Next: Ship → Review',
    );
    expect(
      changeRow(el, 'stage:review').querySelector(
        '[data-slot="team-change-goal"]',
      )?.textContent,
    ).toContain('The reviewer approved the change.');
    expect(
      changeRow(el, 'stage:ship').querySelector(
        '[data-slot="team-change-removed"]',
      )?.textContent,
    ).toContain('The change is merged.');
    expect(chipKeys(el)).toEqual(['stage:review', 'stage:build', 'stage:ship']);
  });

  it('shows every stage title and the text its agents read, on a new team too', () => {
    const replace = STAGES_PROPOSAL as {
      team: { stages: Record<string, unknown>[] };
    };
    const created = {
      ...(RECORDED_NEW_PROPOSAL as object),
      team: {
        ...(RECORDED_NEW_PROPOSAL as { team: object }).team,
        stages: replace.team.stages.map((stage) =>
          stage.id === 'build'
            ? { ...stage, howToWork: 'Write the tests first.' }
            : stage,
        ),
      },
    };
    const el = render(card({ input: created }));
    expect(
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('2 members · 3 stages');
    expect(el.querySelector('li[data-stage-id="plan"]')?.textContent).toContain(
      'The approach is agreed.',
    );
    expect(
      el.querySelector('li[data-stage-id="build"]')?.textContent,
    ).toContain('The change is implemented with tests.');
    expect(
      el.querySelector('li[data-stage-id="review"]')?.textContent,
    ).toContain('The reviewer approved the change.');
    expect(el.querySelector('[data-slot="stage-path-how"]')).toBeNull();
    click(
      el.querySelector<HTMLButtonElement>(
        'li[data-stage-id="build"] > button[aria-expanded]',
      )!,
    );
    expect(
      el.querySelector('[data-slot="stage-path-how"]')?.textContent,
    ).toContain('Write the tests first.');
  });

  it('draws no stages block for a team without stages', () => {
    const el = render(card());
    expect(el.querySelector('[data-slot="team-proposal-stages"]')).toBeNull();
    expect(el.textContent).not.toContain('stages');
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

  it('draws only the members a replacement changes, and no fold over the unchanged ones', () => {
    const el = render(card({ input: BIG_TEAM_CHANGE }));
    expect(
      [
        ...el.querySelectorAll<HTMLElement>(
          'li[data-slot="team-change-entry"][data-change^="member:"]',
        ),
      ].map((li) => li.dataset.change),
    ).toEqual(['member:scribe', 'member:release', 'member:legacy-bot']);
    expect(el.querySelector('[data-member="intake"]')).toBeNull();
    expect(foldOf(el, 'team-proposal-members')).toBeNull();
    expect(
      changeRow(el, 'member:release').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('Changed');
  });

  it('marks the agents a replacement adds or changes, and names whom an added block addresses', () => {
    const el = render(card());
    expect(
      changeRow(el, 'member:coder').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('Changed');
    expect(
      changeRow(el, 'member:tester').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('New');
    expect(
      changeRow(el, 'block:style').querySelector(
        '[data-slot="team-change-audience"] .sr-only',
      )?.textContent,
    ).toBe('Coder');
  });

  it('draws the agents of a new team unfolded, none of them marked', () => {
    const created = render(card({ input: RECORDED_NEW_PROPOSAL }));
    expect(foldOf(created, 'team-proposal-members')).toBeNull();
    expect(created.querySelector('[data-slot="change-tag"]')).toBeNull();
    expect(memberRow(created, 'coder').textContent).toContain('Coder');
  });

  it('draws a long changed value as its own diff, with the changed words marked', () => {
    const input = REPLACE_TO_AUTO_PROPOSAL as { diff: Record<string, unknown> };
    const before =
      '…report the result. ' + 'Never push to main. '.repeat(4) + '…';
    const after =
      '…report the result. ' + 'Save verified notes. '.repeat(4) + '…';
    const el = render(
      card({
        input: {
          ...input,
          diff: {
            ...input.diff,
            changedMembers: [
              {
                id: 'reviewer',
                fields: [
                  {
                    field: 'instructions',
                    before: JSON.stringify(before),
                    after: JSON.stringify(after),
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    const text = changeRow(el, 'member:reviewer').querySelector(
      '[data-slot="team-change-text"]',
    );
    expect(text?.querySelector('[data-slot="diff"]')).not.toBeNull();
    expect(text?.textContent).toContain(before);
    expect(text?.textContent).toContain(after);
    const marks = [...(text?.querySelectorAll('[data-changed]') ?? [])].map(
      (mark) => mark.textContent ?? '',
    );
    expect(marks).toHaveLength(2);
    expect(marks[0]).toContain('Never push to main.');
    expect(marks[1]).toContain('Save verified notes.');
    expect(marks.join(' ')).not.toContain('report the result');
    expect(text?.textContent ?? '').not.toContain('→');
  });

  it('names who proposes each card and counts what it holds, Agent when no one is named', () => {
    const created = render(card({ input: RECORDED_NEW_PROPOSAL }));
    expect(created.textContent).toContain('Agent proposes a new team');
    expect(
      created.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('2 members');
    unmount();

    const named = render(
      card({ input: RECORDED_NEW_PROPOSAL, requester: 'Nick Fury' }),
    );
    expect(named.textContent).toContain('Nick Fury proposes a new team');
    unmount();

    const replaced = render(card({ input: REPLACE_TO_AUTO_PROPOSAL }));
    expect(replaced.textContent).toContain(
      'Agent proposes a change to Review Pair',
    );
    expect(
      replaced.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('5 changes');
    unmount();

    const started = render(
      card({ toolName: RUN_TEAM, input: RUN_START_PROPOSAL }),
    );
    expect(started.textContent).toContain('Agent proposes running a team here');
    expect(
      started.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('2 agents beside this chat');
    unmount();

    const changed = render(
      card({ toolName: RUN_TEAM, input: RUN_CHANGE_PROPOSAL }),
    );
    expect(changed.textContent).toContain(
      'Agent proposes changing the running team',
    );
    expect(
      changed.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('3 changes');
  });

  it('draws a changed member as its entry, each changed field as was → now', () => {
    const el = render(card());
    const coder = changeRow(el, 'member:coder');
    expect(coder.querySelector('[data-slot="change-tag"]')?.textContent).toBe(
      'Changed',
    );
    expect(coder.textContent).toContain(
      'Approval: Asks first → Runs without asking',
    );
    expect(coder.textContent).toContain('Model: not set → sonnet');
    expect(coder.textContent).toContain('Effort: not set → high');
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

  it('pressing a change chip unfolds its entry when the reader folded it, and folds none', () => {
    const el = render(card({ input: BIG_TEAM_CHANGE }));
    const headOf = (key: string) =>
      changeRow(el, key).querySelector<HTMLButtonElement>(
        ':scope > button[aria-expanded]',
      )!;
    const heads = () =>
      [
        ...el.querySelectorAll<HTMLButtonElement>(
          'li[data-slot="team-change-entry"] > button[aria-expanded]',
        ),
      ].map((head) => head.getAttribute('aria-expanded'));
    click(headOf('member:release'));
    expect(headOf('member:release').getAttribute('aria-expanded')).toBe(
      'false',
    );
    const before = heads();
    click(chipOf(el, 'member:release')!);
    expect(headOf('member:release').getAttribute('aria-expanded')).toBe('true');
    expect(heads().filter((value, index) => value !== before[index])).toEqual([
      'true',
    ]);
  });

  it('brings the row a chip names into view and flashes it, for a member, a stage, a block and the team line', () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    const changeEl = render(card({ input: BIG_TEAM_CHANGE }));
    click(chipOf(changeEl, 'member:release')!);
    const release = changeRow(changeEl, 'member:release');
    expect(scrolled.at(-1)).toBe(release);
    expect(release.className).toContain('cc-flash');
    unmount();

    const autoEl = render(card());
    click(chipOf(autoEl, 'block:style')!);
    expect(scrolled.at(-1)).toBe(changeRow(autoEl, 'block:style'));
    expect(changeRow(autoEl, 'block:style').className).toContain('cc-flash');
    click(chipOf(autoEl, 'team:description')!);
    const line = autoEl.querySelector('[data-slot="team-line"]')!;
    expect(scrolled.at(-1)).toBe(line);
    expect(line.className).toContain('cc-flash');
    expect(changeRow(autoEl, 'block:style').className).not.toContain(
      'cc-flash',
    );
    unmount();

    const stagesEl = render(card({ input: STAGES_PROPOSAL }));
    click(chipOf(stagesEl, 'stage:review')!);
    const review = changeRow(stagesEl, 'stage:review');
    expect(scrolled.at(-1)).toBe(review);
    expect(review.className).toContain('cc-flash');
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('names on each chip what a change touches, and lists a removed block with the members it reached', () => {
    const el = render(card({ input: BIG_TEAM_CHANGE }));
    expect(chipOf(el, 'member:release')?.textContent).toContain(
      '— technical settings',
    );
    expect(chipOf(el, 'member:scribe')?.textContent).toContain(
      'runs without asking',
    );
    expect(chipOf(el, 'block:old-note')?.textContent).toContain(
      '− instruction block “Old note”',
    );
    expect(
      changeRow(el, 'block:old-note').querySelector(
        '[data-slot="team-change-audience"] .sr-only',
      )?.textContent,
    ).toContain('Legacy bot');
  });

  it('shows seven members whole, and folds an eighth into Show 2 more', () => {
    const body = BIG_TEAM_PROPOSAL as { team: { members: unknown[] } };
    const seven = render(
      card({
        input: {
          ...body,
          team: { ...body.team, members: body.team.members.slice(0, 7) },
        },
      }),
    );
    expect(foldOf(seven, 'team-proposal-members')).toBeNull();
    expect(seven.querySelectorAll('li[data-member]')).toHaveLength(7);
    unmount();

    const eight = render(card({ input: BIG_TEAM_PROPOSAL }));
    expect(foldOf(eight, 'team-proposal-members')?.textContent).toBe(
      'Show 2 more',
    );
    expect(eight.querySelectorAll('li[data-member]')).toHaveLength(6);
  });

  it('lists a removed member, stage and block struck through, after the kept entries of their kind', () => {
    const el = render(card({ input: BIG_TEAM_CHANGE }));
    const legacy = changeRow(el, 'member:legacy-bot');
    expect(legacy.querySelector('[data-slot="change-tag"]')?.textContent).toBe(
      'Removed',
    );
    expect(legacy.querySelector('span.line-through')?.textContent).toBe(
      'Legacy bot',
    );
    const gate = changeRow(el, 'stage:legacy-gate');
    expect(gate.querySelector('[data-slot="change-tag"]')?.textContent).toBe(
      'Removed',
    );
    expect(gate.querySelector('span.line-through')?.textContent).toBe(
      'Legacy gate',
    );
    expect(
      changeRow(el, 'block:old-note').querySelector('span.line-through')
        ?.textContent,
    ).toBe('Old note');
    const keysOf = (prefix: string) =>
      [
        ...el.querySelectorAll<HTMLElement>(
          'li[data-slot="team-change-entry"][data-change^="' + prefix + '"]',
        ),
      ].map((li) => li.dataset.change);
    expect(keysOf('member:').at(-1)).toBe('member:legacy-bot');
    expect(keysOf('stage:').at(-1)).toBe('stage:legacy-gate');
  });

  it('draws a new team’s stage path: the first message names its member, a fork reads X or Y, the last stage ends the run', () => {
    const el = render(card({ input: BIG_TEAM_PROPOSAL }));
    const path = el.querySelector('[data-slot="stage-path"]')!;
    const entry = path.querySelector('li')!;
    expect(entry.textContent).toContain('First message');
    expect(entry.textContent).toContain('Intake');
    expect(
      path.querySelector('li[data-stage-id="triage"]')?.textContent,
    ).toContain('Fix or Docs');
    expect(
      path.querySelector('li[data-stage-id="fix"]')?.textContent,
    ).toContain('3a');
    expect(
      path.querySelector('li[data-stage-id="docs"]')?.textContent,
    ).toContain('3b');
    click(foldOf(el, 'team-proposal-stages')!);
    expect(
      el.querySelector('li[data-stage-id="notify"]')?.textContent,
    ).toContain('ends the run');
    unmount();

    const changed = render(card({ input: BIG_TEAM_CHANGE }));
    expect(changed.querySelector('[data-slot="stage-path"]')).toBeNull();
    expect(changeRow(changed, 'stage:approve').textContent).toContain(
      'Next: Ship → Ship, Notify',
    );
  });

  it('lists each team instruction block with Everyone or the members it reaches', () => {
    const el = render(card({ input: BIG_TEAM_PROPOSAL }));
    expect(blockRow(el, 'rules').textContent).toContain('Everyone');
    expect(blockRow(el, 'fix-notes').textContent).toContain('Fixer, Docs');
  });

  it('draws only the stages a replacement adds, changes or removes, as entries', () => {
    const el = render(card({ input: BIG_TEAM_CHANGE }));
    expect(
      [
        ...el.querySelectorAll<HTMLElement>(
          'li[data-slot="team-change-entry"][data-change^="stage:"]',
        ),
      ].map((li) => li.dataset.change),
    ).toEqual(['stage:review', 'stage:approve', 'stage:legacy-gate']);
    expect(el.querySelector('[data-slot="team-proposal-stages"]')).toBeNull();
  });

  it('draws a new team’s stage path: the first message names its member, a fork reads X or Y, the last stage ends the run', () => {
    const el = render(card({ input: BIG_TEAM_PROPOSAL }));
    const path = el.querySelector('[data-slot="stage-path"]')!;
    const entry = path.querySelector('li')!;
    expect(entry.textContent).toContain('First message');
    expect(entry.textContent).toContain('Intake');
    expect(
      path.querySelector('li[data-stage-id="triage"]')?.textContent,
    ).toContain('Fix or Docs');
    expect(
      path.querySelector('li[data-stage-id="fix"]')?.textContent,
    ).toContain('3a');
    expect(
      path.querySelector('li[data-stage-id="docs"]')?.textContent,
    ).toContain('3b');
    click(foldOf(el, 'team-proposal-stages')!);
    expect(
      el.querySelector('li[data-stage-id="notify"]')?.textContent,
    ).toContain('ends the run');
    unmount();

    const changed = render(card({ input: BIG_TEAM_CHANGE }));
    expect(changed.querySelector('[data-slot="stage-path"]')).toBeNull();
    expect(changeRow(changed, 'stage:approve').textContent).toContain(
      'Next: Ship → Ship, Notify',
    );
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
      openFold(el);
      expect(verdictOf(el).dataset.outcome).toBe('yes');
      expect(verdictOf(el).textContent).toContain('Saved Billing’s overlay');
      expect(verdictOf(el).textContent).not.toContain('Saved as');
      expect(buttonNamed(el, 'Open team')).toBeUndefined();
      click(buttonNamed(el, 'Open project')!);
      expect(onOpenProject).toHaveBeenCalledWith(
        (OVERLAY_ONLY_PROPOSAL as { overlay: { projectId: string } }).overlay
          .projectId,
      );
    });

    it('offers no project where the surface cannot open one, as on the project’s own page', () => {
      const el = render(
        card({
          input: OVERLAY_ONLY_PROPOSAL,
          verdict: true,
          outcome: { kind: 'saved', slug: 'review-pair' },
          onOpenTeam: vi.fn(),
        }),
      );
      openFold(el);
      expect(buttonNamed(el, 'Open project')).toBeUndefined();
      expect(buttonNamed(el, 'Open team')).toBeUndefined();
    });

    it('offers no canvas where the surface cannot open one', () => {
      const el = render(
        card({
          verdict: true,
          outcome: { kind: 'saved', slug: 'review-pair' },
        }),
      );
      openFold(el);
      expect(buttonNamed(el, 'Open team')).toBeUndefined();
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

    it('reads an approval with no outcome on its row as approved, not saved', () => {
      const el = render(card({ verdict: true }));
      openFold(el);
      expect(verdictOf(el).dataset.outcome).toBe('yes');
      expect(verdictOf(el).textContent).toContain('You approved');
      expect(verdictOf(el).textContent).not.toContain('Saved');
    });

    it('reads a declined card with the note it carried', () => {
      const el = render(card({ verdict: false, answer: 'one reviewer only' }));
      openFold(el);
      expect(verdictOf(el).dataset.outcome).toBe('no');
      expect(verdictOf(el).textContent).toContain('You declined');
      expect(verdictOf(el).textContent).toContain('one reviewer only');
      expect(buttonNamed(el, 'Approve')).toBeUndefined();
    });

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

    it('folds a settled proposal to its summary; a press opens its changes and verdict, the verdict carrying the answer’s time', () => {
      const answeredAt = '2026-11-30T15:31:00';
      const el = render(
        card({
          verdict: true,
          verdictTime: answeredAt,
          outcome: { kind: 'saved', slug: 'review-pair' },
        }),
      );
      const summary =
        el.querySelector('[data-slot="settled-card-summary"]')?.textContent ??
        '';
      expect(
        summary.startsWith('You approved · Saved as “review-pair” · '),
      ).toBe(true);
      expect(summary).toContain('Coder');
      expect(el.querySelector('[data-slot="team-change-list"]')).toBeNull();
      pressFold(el);
      expect(changeRow(el, 'member:coder')).not.toBeNull();
      expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
      expect(verdictOf(el).textContent).toContain(formatClockTime(answeredAt));
      pressFold(el);
      expect(el.querySelector('[data-slot="team-change-list"]')).toBeNull();
    });

    it('says a card taken down unanswered expired', () => {
      const el = render(card({ expired: true }));
      expect(el.textContent).toContain('⏱ expired');
      expect(buttonNamed(el, 'Approve')).toBeUndefined();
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

  it('draws the start card: the plan, this chat as manager, and each agent with its task', () => {
    const el = render(startCard());

    expect(proposalCard(el)?.getAttribute('data-mode')).toBe('run-start');
    expect(el.textContent).toContain('Agent proposes running a team here');
    expect(
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('2 agents beside this chat');
    const plan = el.querySelector('[data-slot="run-team-plan"]')!;
    expect(plan.querySelectorAll('li')).toHaveLength(3);
    expect(plan.textContent).toContain('This chat merges the two results');
    expect(memberRow(el, 'agent').textContent).toContain('This chat');
    expect(runOf(memberRow(el, 'agent'))).toContain('claude · default');
    expect(memberRow(el, 'agent').textContent).toContain(
      'Coordinates the team',
    );
    expect(memberRow(el, 'coder').textContent).toContain(
      'Task Change the parser and the card',
    );
    expect(runOf(memberRow(el, 'coder'))).toContain('claude · sonnet');
    expect(runOf(memberRow(el, 'reviewer'))).toContain(
      'codex · default · Profile Manifest lab',
    );
    expect(memberRow(el, 'coder').textContent).not.toContain('Profile');
    expect(memberRow(el, 'reviewer').textContent).toContain(
      'Runs without asking',
    );
    expect(buttonNamed(el, 'Start')?.disabled).toBe(false);
    expect(buttonNamed(el, 'Decline')).toBeDefined();
  });

  it('names the default profile on an agent the card says runs there, and none on a card raised before profiles', () => {
    const start = RUN_START_PROPOSAL as {
      lead: object;
      members: { member: object; task: string }[];
    };
    const el = render(
      card({
        toolName: RUN_TEAM,
        input: {
          ...start,
          lead: { ...start.lead, profile: null },
          members: [
            {
              ...start.members[0]!,
              member: { ...start.members[0]!.member, profile: null },
            },
            start.members[1]!,
          ],
        },
      }),
    );

    expect(runOf(memberRow(el, 'agent'))).toContain(
      'claude · default · Profile default',
    );
    expect(runOf(memberRow(el, 'coder'))).toContain(
      'claude · sonnet · Profile default',
    );
    expect(runOf(memberRow(el, 'reviewer'))).toContain(
      'codex · default · Profile Manifest lab',
    );
    expect(memberRow(render(startCard()), 'coder').textContent).not.toContain(
      'Profile',
    );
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

  it('holds Start while this chat queues messages, and says why', () => {
    const onRespond = vi.fn();
    const el = render(
      <QueuedMessagesContext.Provider value={2}>
        {startCard({ onRespond })}
      </QueuedMessagesContext.Provider>,
    );

    expect(buttonNamed(el, 'Start')?.disabled).toBe(true);
    expect(el.textContent).toContain('Send or clear the queued messages first');
    expect(buttonNamed(el, 'Decline')?.disabled).toBe(false);
    click(buttonNamed(el, 'Start')!);
    expect(onRespond).not.toHaveBeenCalled();
  });

  it('draws the change card: added, removed and changed agents, each field before and after', () => {
    const el = render(changeCard());

    expect(proposalCard(el)?.getAttribute('data-mode')).toBe('run-change');
    expect(el.textContent).toContain(
      'Agent proposes changing the running team',
    );
    expect(
      el.querySelector('[data-slot="team-proposal-count"]')?.textContent,
    ).toBe('3 changes');
    expect(chipKeys(el)).toEqual([
      'member:tester',
      'member:reviewer',
      'member:coder',
    ]);
    expect(
      memberRow(el, 'tester').querySelector('[data-slot="change-tag"]')
        ?.textContent,
    ).toBe('New');
    expect(memberRow(el, 'tester').textContent).toContain(
      'Task Run the test suite after each change',
    );
    expect(memberRow(el, 'tester').textContent).toContain(
      'Runs without asking',
    );
    expect(memberRow(el, 'reviewer').getAttribute('data-gone')).toBe('true');
    expect(memberRow(el, 'reviewer').textContent).toContain(
      'Finishes its current call, then leaves',
    );
    expect(memberRow(el, 'coder').textContent).toContain(
      'Role: Writes the change → Writes the change and its tests',
    );
    expect(memberRow(el, 'coder').textContent).toContain(
      'Instructions changed — open to see',
    );
    openMember(el, 'coder');
    expect(memberRow(el, 'coder').textContent).toContain(
      'ask before touching the daemon',
    );
    expect(buttonNamed(el, 'Apply')).toBeDefined();
    expect(buttonNamed(el, 'Decline')).toBeDefined();
  });

  it('brings a run change row into view from its chip, and invents no CLI or approval for an agent the run team does not list', () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    const el = render(changeCard());
    click(chipOf(el, 'member:coder')!);
    expect(scrolled.at(-1)).toBe(memberRow(el, 'coder'));
    expect(memberRow(el, 'coder').className).toContain('cc-flash');
    const reviewer = memberRow(el, 'reviewer');
    expect(reviewer.textContent).toContain(
      'Finishes its current call, then leaves',
    );
    expect(reviewer.textContent).not.toContain('Asks first');
    expect(reviewer.textContent).not.toContain('claude');
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('names the profile an updated agent runs on when only its model changes, the default one included, and none on a card raised before the field', () => {
    const input = RUN_CHANGE_PROPOSAL as { changes: Record<string, unknown>[] };
    const modelOnly = (
      memberId: string,
      extra: Record<string, unknown>,
    ): Record<string, unknown> => ({
      op: 'update',
      memberId,
      name: memberId,
      fields: [{ field: 'model', before: 'sonnet', after: 'opus' }],
      task: null,
      ...extra,
    });
    const rowOf = (extra: Record<string, unknown>): string =>
      memberRow(
        render(
          card({
            toolName: RUN_TEAM,
            input: { ...input, changes: [modelOnly('coder', extra)] },
          }),
        ),
        'coder',
      ).textContent ?? '';

    expect(rowOf({ profile: 'Work account' })).toContain(
      'Profile Work account',
    );
    expect(rowOf({ profile: null })).toContain('Profile default');
    expect(rowOf({})).not.toContain('Profile');
  });

  it('names a model change as was → now, and quotes a long instruction change as an excerpt', () => {
    const input = RUN_CHANGE_PROPOSAL as { changes: Record<string, unknown>[] };
    const before = 'Stay in the parser. '.repeat(20) + 'Ask first.';
    const after =
      'Stay in the parser. '.repeat(20) + 'Ask before every daemon call.';
    const el = render(
      card({
        toolName: RUN_TEAM,
        input: {
          ...input,
          changes: [
            {
              op: 'update',
              memberId: 'coder',
              name: 'Coder',
              fields: [
                { field: 'model', before: 'sonnet', after: 'opus' },
                { field: 'profile', before: null, after: 'Manifest lab' },
                { field: 'instructions', before, after },
              ],
              task: null,
            },
          ],
        },
      }),
    );
    expect(memberRow(el, 'coder').textContent).toContain(
      'Model: sonnet → opus',
    );
    expect(memberRow(el, 'coder').textContent).toContain(
      'Profile: not set → Manifest lab',
    );
    openMember(el, 'coder');
    expect(memberRow(el, 'coder').textContent).toContain('Ask first.');
    expect(memberRow(el, 'coder').textContent).toContain(
      'Ask before every daemon call.',
    );
    expect(memberRow(el, 'coder').textContent).not.toContain(before);
    expect(memberRow(el, 'coder').textContent).not.toContain(after);
  });

  it('folds a settled start to its summary; a press opens its plan and agents, with no receipt', () => {
    const el = render(
      startCard({ verdict: true, outcome: { kind: 'started' } }),
    );
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('You approved');
    expect(el.querySelectorAll('[data-slot="run-team-plan"] li')).toHaveLength(
      0,
    );
    pressFold(el);
    expect(el.querySelectorAll('[data-slot="run-team-plan"] li')).toHaveLength(
      3,
    );
    expect(runOf(memberRow(el, 'coder'))).toContain('claude · sonnet');
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
  });

  it('says what became of a start', () => {
    const el = render(
      startCard({ verdict: true, outcome: { kind: 'started' } }),
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('Team started');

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
