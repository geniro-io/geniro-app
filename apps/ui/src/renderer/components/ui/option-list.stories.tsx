import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { OptionList } from './option-list';

const OPTIONS = ['SQLite', 'Postgres', 'A local file, no database at all'];

const meta = {
  title: 'Primitives/OptionList',
  component: OptionList,
  args: { options: OPTIONS, selected: [], arity: 'one', onPick: () => {} },
} satisfies Meta<typeof OptionList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => {
    function OptionListDemo(): React.JSX.Element {
      const [selected, setSelected] = useState<string[]>(['SQLite']);
      return (
        <OptionList
          options={OPTIONS}
          selected={selected}
          arity="one"
          label="Storage engine"
          onPick={(option) => setSelected([option])}
        />
      );
    }
    return <OptionListDemo />;
  },
};

export const PickMany: Story = {
  render: () => {
    function OptionListDemo(): React.JSX.Element {
      const [selected, setSelected] = useState<string[]>(['SQLite']);
      return (
        <OptionList
          options={OPTIONS}
          selected={selected}
          arity="many"
          label="Storage engines to consider"
          onPick={(option) =>
            setSelected((current) =>
              current.includes(option)
                ? current.filter((item) => item !== option)
                : [...current, option],
            )
          }
        />
      );
    }
    return <OptionListDemo />;
  },
};

export const AnswerOnClick: Story = {
  render: () => (
    <OptionList
      options={['Yes, proceed', 'No, stop here']}
      selected={[]}
      arity="none"
      label="Proceed with the migration?"
      onPick={() => {}}
    />
  ),
};

export const Disabled: Story = {
  render: () => (
    <OptionList
      options={OPTIONS}
      selected={['SQLite']}
      arity="one"
      disabled
      label="Storage engine (already answered)"
      onPick={() => {}}
    />
  ),
};

/**
 * Unpressable, and drawn at FULL strength — a question somebody else answers,
 * where the options are the whole point of the row and the reader is not the
 * one who can pick. Compare with `Disabled` above: same inertness, readable
 * text.
 */
export const Inert: Story = {
  render: () => (
    <OptionList
      options={OPTIONS}
      selected={[]}
      arity="one"
      inert
      label="Storage engine (the caller answers this)"
      onPick={() => {}}
    />
  ),
};

/**
 * Options that carry the asker's own explanation. The label still names each
 * option; the muted line under it is its description. One option per line.
 */
export const WithDetails: Story = {
  render: () => (
    <OptionList
      options={['Start', 'Change the plan', 'Cause only, no fix']}
      details={[
        'The team runs the plan as written: find the cause, fix it on a draft PR.',
        'Type what to change and a revised plan is shown before anything starts.',
        null,
      ]}
      selected={['Start']}
      arity="one"
      label="Start this plan?"
      onPick={() => {}}
    />
  ),
};

/**
 * The reported case: two short options, each with a short explanation, one
 * per line and without a frame each.
 */
export const ShortDetails: Story = {
  render: () => (
    <OptionList
      options={['Nothing', 'Have notes']}
      details={['Only the choice above.', 'Type them into Other.']}
      selected={['Nothing']}
      arity="one"
      label="Anything to add?"
      onPick={() => {}}
    />
  ),
};

/** Ways inside a form: the picked one also carries a tint, as the setup guide draws its team ways. */
export const TintChosen: Story = {
  render: () => (
    <div className="w-[420px] rounded-card bg-accent p-[12px]">
      <OptionList
        options={['Build with AI', 'Start with an example', 'Start empty']}
        details={[
          'Describe the team. An agent helps you assemble it.',
          'Planner, Builder, Reviewer. Edit each role to fit your work.',
          'Add the members yourself.',
        ]}
        selected={['Build with AI']}
        arity="one"
        tintChosen
        label="How to build the team"
        onPick={() => {}}
      />
    </div>
  ),
};
