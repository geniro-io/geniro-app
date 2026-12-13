import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import {
  CONTRADICTION_ITEM,
  DUPLICATE_ITEM,
  INSTRUCTION_REVIEW,
} from '../__fixtures__/recommendations';
import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import {
  CombinedTextChange,
  ContradictionOptions,
  FindingTag,
  INSTRUCTION_FINDINGS,
  InstructionReview,
  type MeasureTextChange,
  SizeCaption,
  SourceList,
  TextEdits,
} from './recommendation-text-change';

const answering =
  (answer: Awaited<ReturnType<MeasureTextChange>>): MeasureTextChange =>
  () =>
    Promise.resolve(answer);

const failing: MeasureTextChange = () => Promise.reject(new Error('offline'));

function Options({ locked }: { locked: boolean }): React.JSX.Element {
  const [chosen, setChosen] = useState<string | null>(locked ? 'b' : null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return (
    <ContradictionOptions
      itemId="W-11"
      options={CONTRADICTION_ITEM.options!}
      chosen={chosen}
      locked={locked}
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
      onPick={setChosen}
    />
  );
}

function Parts(): React.JSX.Element {
  return (
    <PhoneWidth>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">
          {INSTRUCTION_FINDINGS.map((finding) => (
            <FindingTag key={finding} finding={finding} />
          ))}
        </div>
        <SizeCaption textChange={DUPLICATE_ITEM.textChange!} />
        <SourceList sources={DUPLICATE_ITEM.sources!} />
        <TextEdits
          changes={DUPLICATE_ITEM.changes!}
          textChange={DUPLICATE_ITEM.textChange}
        />
        <Options locked={false} />
        <Options locked />
        <InstructionReview review={INSTRUCTION_REVIEW} />
        <CombinedTextChange
          ids={['W-10']}
          choices={{}}
          measure={answering({
            textChange: DUPLICATE_ITEM.textChange!,
            unavailable: null,
          })}
        />
        <CombinedTextChange
          ids={['W-10']}
          choices={{}}
          measure={answering({
            textChange: null,
            unavailable: 'the team was edited since the analysis',
          })}
        />
        <CombinedTextChange ids={['W-10']} choices={{}} measure={failing} />
      </div>
    </PhoneWidth>
  );
}

const meta = {
  title: 'Components/RecommendationTextChange',
  component: Parts,
} satisfies Meta<typeof Parts>;

export default meta;
type Story = StoryObj<typeof meta>;

export const States: Story = {
  render: () => (
    <ThemePair surface="block">
      <Parts />
    </ThemePair>
  ),
};
