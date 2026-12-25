import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import {
  CONTRADICTION_ITEM,
  DUPLICATE_ITEM,
  EXTERNAL_ITEM,
  HOTSPOTS,
  INSTRUCTION_ITEMS,
  INSTRUCTION_REVIEW,
  ITEMS,
  LOOK,
  MEMBERS,
  recommendation,
  SAMPLED_TEAM_STATS,
  SYSTEM_ITEMS,
  SYSTEM_TOOL_ITEM,
  TEAM_STATS,
  TIMING,
} from '../__fixtures__/recommendations';
import type { ProjectRef } from '../projects/use-projects';
import {
  type MeasureTextChange,
  type RecommendationTextChangeView,
} from './recommendation-text-change';
import {
  RecommendationsCard,
  type RecommendationView,
} from './recommendations-card';

/** Selecting, with a working Apply that moves the card to "applying". */
function SelectingDemo(): React.JSX.Element {
  const [applied, setApplied] = useState<string[] | null>(null);
  const [kept, setKept] = useState(false);
  return (
    <div className="w-[600px]">
      <RecommendationsCard
        look={LOOK}
        summary="Most of each run goes to the reviewer: the two reviews run one after the other, and QA runs its checklist on opus."
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={HOTSPOTS}
        members={MEMBERS}
        team
        items={ITEMS}
        applied={applied}
        outcomes={{}}
        keptAsReport={kept}
        onApply={setApplied}
        onKeep={() => {
          setKept(true);
          setApplied(ITEMS.map((item) => item.id));
        }}
      />
    </div>
  );
}

const meta = {
  title: 'Components/RecommendationsCard',
  component: SelectingDemo,
} satisfies Meta<typeof SelectingDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selecting: Story = {};

export const Applied: Story = {
  render: () => (
    <div className="w-[560px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={HOTSPOTS}
        team
        items={ITEMS}
        applied={['W-1', 'R-1']}
        outcomes={{
          'W-1': {
            status: 'applied',
            note: null,
            backup: '.backups/dev-team.2026-10-14T21-05-33.yaml',
          },
          'R-1': {
            status: 'failed',
            note: '.claude/rules/billing.md changed since the analysis',
            backup: null,
          },
        }}
      />
    </div>
  ),
};

export const KeptAsReport: Story = {
  render: () => (
    <div className="w-[560px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={HOTSPOTS}
        team
        items={ITEMS}
        applied={ITEMS.map((item) => item.id)}
        keptAsReport
        outcomes={{}}
      />
    </div>
  ),
};

export const PlainChat: Story = {
  render: () => (
    <div className="w-[420px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        hotspots={[
          {
            title: 'The test suite ran four times',
            node: null,
            why: 'Each fix re-ran the whole suite instead of the one failing spec: 4 × 6m of the 3h.',
            items: ['R-1'],
          },
        ]}
        team={false}
        items={[recommendation('R-1'), recommendation('R-2')]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const WithMemory: Story = {
  render: () => (
    <div className="w-[420px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team={false}
        items={[
          recommendation('R-1'),
          recommendation('M-1', {
            territory: 'domain',
            kind: 'update',
            location: 'm12',
            title: 'Correct the stale billing-cycle note',
          }),
        ]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const WithProject: Story = {
  render: () => (
    <div className="w-[420px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team={false}
        items={[
          recommendation('R-1'),
          recommendation('M-1'),
          recommendation('P-1'),
        ]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const WithKnowledgeMove: Story = {
  render: () => (
    <div className="w-[420px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team={false}
        items={[
          {
            ...recommendation('P-1'),
            title: 'Take the release steps out of the instructions',
          },
          {
            ...recommendation('K-1'),
            target: 'knowledge',
            kind: 'add',
            title: 'Keep the release steps as a document',
            document: {
              place: 'project:p1',
              handle: null,
              title: 'Release checklist',
            },
            movesWith: 'P-1',
          },
        ]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const WithOverlay: Story = {
  render: () => (
    <div className="w-[420px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={[
          recommendation('W-1'),
          recommendation('P-1'),
          recommendation('O-1', {
            target: 'overlay',
            kind: 'member',
            location: 'p-billing',
            title: 'Run the billing project’s reviewer on a stronger model',
            change: 'members:\n  - id: reviewer\n    model: opus',
          }),
        ]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <div className="w-[560px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={[]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const WithPopulation: Story = {
  render: () => (
    <div className="w-[560px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={SAMPLED_TEAM_STATS}
        hotspots={HOTSPOTS}
        team
        items={[...ITEMS, EXTERNAL_ITEM]}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const PartlyRead: Story = {
  render: () => (
    <div className="w-[560px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={SAMPLED_TEAM_STATS}
        notFolded={32}
        hotspots={HOTSPOTS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const NoneRead: Story = {
  render: () => (
    <div className="w-[560px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={null}
        notFolded={140}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const PartlyReadPhone: Story = {
  render: () => (
    <div className="w-[360px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={SAMPLED_TEAM_STATS}
        notFolded={32}
        hotspots={HOTSPOTS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

export const Phone: Story = {
  render: () => (
    <div className="w-[360px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={HOTSPOTS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={() => undefined}
      />
    </div>
  ),
};

const SYSTEM_PROJECTS: ProjectRef[] = [
  { id: 'p1', name: 'Billing', folder: '/work/billing' },
  { id: 'p2', name: 'Storefront', folder: '/work/storefront' },
];

export const SystemSelecting: Story = {
  render: () => (
    <div className="w-[600px]">
      <RecommendationsCard
        look={LOOK}
        summary="Two changes to Geniro itself: the reader hides the error of a failed call, and the preamble does not say when to flag an issue."
        timing={null}
        team={false}
        items={SYSTEM_ITEMS}
        applied={null}
        outcomes={{}}
        actions={{ projects: SYSTEM_PROJECTS, onAction: () => undefined }}
      />
    </div>
  ),
};

export const SystemFiled: Story = {
  render: () => (
    <div className="w-[600px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={SYSTEM_ITEMS}
        applied={['G-1', 'G-2']}
        outcomes={{
          'G-1': { status: 'applied', note: 'filed BIL-41', backup: null },
          'G-2': {
            status: 'applied',
            note: 'filed to start BIL-42',
            backup: null,
          },
        }}
        actions={{ projects: SYSTEM_PROJECTS, onAction: () => undefined }}
      />
    </div>
  ),
};

export const SystemStartFailed: Story = {
  render: () => (
    <div className="w-[600px]">
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={SYSTEM_ITEMS}
        applied={['G-1', 'G-2']}
        outcomes={{
          'G-1': { status: 'applied', note: 'started BIL-43', backup: null },
          'G-2': {
            status: 'failed',
            note: 'could not start BIL-44: the project folder is gone',
            backup: null,
          },
        }}
        actions={{ projects: SYSTEM_PROJECTS, onAction: () => undefined }}
      />
    </div>
  ),
};

export const SystemToolItem: Story = {
  render: () => (
    <div className="w-[600px]">
      <RecommendationsCard
        look={LOOK}
        summary="Two changes to Geniro itself: the reader hides the error of a failed call, and the preamble does not say when to flag an issue."
        timing={null}
        team={false}
        items={[...SYSTEM_ITEMS, SYSTEM_TOOL_ITEM]}
        applied={null}
        outcomes={{}}
        actions={{ projects: SYSTEM_PROJECTS, onAction: () => undefined }}
      />
    </div>
  ),
};
const size = (chars: number) => ({
  chars,
  approxTokens: Math.round(chars / 4),
});

const measureDuplicate: MeasureTextChange = () =>
  Promise.resolve({
    textChange: DUPLICATE_ITEM.textChange!,
    unavailable: null,
  });

function InstructionDemo({
  items = INSTRUCTION_ITEMS,
  picked = false,
  width = 600,
  measure = measureDuplicate,
}: {
  items?: RecommendationView[];
  picked?: boolean;
  width?: number;
  measure?: MeasureTextChange;
}): React.JSX.Element {
  const [applied, setApplied] = useState<string[] | null>(null);
  const [ticked, setTicked] = useState<readonly string[]>(
    picked ? ['W-11'] : [],
  );
  const [choices, setChoices] = useState<Record<string, string>>(
    picked ? { 'W-11': 'a' } : {},
  );
  const [open, setOpen] = useState<ReadonlySet<string>>(
    new Set(['W-10:change', 'W-10:why']),
  );
  return (
    <div style={{ maxWidth: width }}>
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team
        items={items}
        applied={applied}
        outcomes={{}}
        instructionReview={INSTRUCTION_REVIEW}
        measure={measure}
        selection={{
          picked: ticked,
          setPicked: setTicked,
          choices,
          setChoice: (id, option) =>
            setChoices((current) => ({ ...current, [id]: option })),
        }}
        appliedChoices={choices}
        folds={{
          isOpen: (key) => open.has(key),
          toggle: (key) =>
            setOpen((current) => {
              const next = new Set(current);
              if (!next.delete(key)) {
                next.add(key);
              }
              return next;
            }),
        }}
        onApply={setApplied}
      />
    </div>
  );
}

export const InstructionFindings: Story = { render: () => <InstructionDemo /> };

export const ContradictionPicked: Story = {
  render: () => <InstructionDemo items={[CONTRADICTION_ITEM]} picked />,
};

export const NoFindings: Story = {
  render: () => <InstructionDemo items={[]} />,
};

const HUGE: RecommendationTextChangeView = {
  team: { before: size(999_999), after: size(1) },
  members: [
    {
      memberId: 'a-reviewer-with-a-forty-character-id-xyz',
      before: size(999_999),
      after: size(1),
    },
  ],
};

export const LongTextsAndIds: Story = {
  render: () => (
    <InstructionDemo
      width={358}
      measure={() => Promise.resolve({ textChange: HUGE, unavailable: null })}
      items={[
        {
          ...DUPLICATE_ITEM,
          title:
            'The push rule is written twice, once in the shared block every member gets and once again in the builder’s own instructions, in slightly different words',
          textChange: HUGE,
          sources: [
            {
              path: 'members/a-reviewer-with-a-forty-character-id-xyz/instructions',
              quote: 'Never push to main. '.repeat(30),
            },
          ],
          changes: [
            {
              path: 'members/a-reviewer-with-a-forty-character-id-xyz/instructions',
              before: 'Never push to main. '.repeat(40),
              after: 'Never push to main.',
            },
          ],
        },
        CONTRADICTION_ITEM,
      ]}
    />
  ),
};
