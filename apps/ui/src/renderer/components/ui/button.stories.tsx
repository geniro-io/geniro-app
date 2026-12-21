import type { Meta, StoryObj } from '@storybook/react-vite';
import { MoreHorizontal, Plus, RefreshCw, X } from 'lucide-react';

import { PhoneWidth, StateGrid, ThemePair } from '../../__stories__/sheet';
import { Button } from './button';

type ButtonState = 'rest' | 'hover' | 'active' | 'focus' | 'disabled' | 'busy';

const PREVIEW_OF: Partial<Record<ButtonState, 'hover' | 'active' | 'focus'>> = {
  hover: 'hover',
  active: 'active',
  focus: 'focus',
};

function StateButton({
  variant,
  label,
  busyLabel,
  state,
}: {
  variant: 'default' | 'secondary' | 'ghost' | 'destructive';
  label: string;
  busyLabel: string;
  state: ButtonState;
}): React.JSX.Element {
  if (state === 'busy') {
    return (
      <Button variant={variant} busy busyLabel={busyLabel}>
        {label}
      </Button>
    );
  }
  return (
    <Button
      variant={variant}
      disabled={state === 'disabled'}
      data-preview={PREVIEW_OF[state]}>
      {label}
    </Button>
  );
}

const STATES: readonly ButtonState[] = [
  'rest',
  'hover',
  'active',
  'focus',
  'disabled',
  'busy',
];

const ROWS = [
  {
    label: 'Primary',
    variant: 'default',
    text: 'Continue',
    busy: 'Saving…',
  },
  {
    label: 'Secondary',
    variant: 'secondary',
    text: 'Check',
    busy: 'Checking…',
  },
  {
    label: 'Ghost',
    variant: 'ghost',
    text: 'Cancel',
    busy: 'Loading…',
  },
  {
    label: 'Danger',
    variant: 'destructive',
    text: 'Delete',
    busy: 'Deleting…',
  },
] as const;

const meta = {
  title: 'Primitives/Button',
  component: Button,
  args: { children: 'Continue' },
  argTypes: {
    variant: {
      control: 'select',
      options: [
        'default',
        'destructive',
        'outline',
        'secondary',
        'update',
        'ghost',
        'link',
      ],
    },
    size: { control: 'select', options: ['default', 'sm', 'lg', 'icon'] },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/**
 * The sheet's state grid, in both themes. Hover and press change the tone
 * only; the busy state draws its spinner before its busy words and is never
 * narrower than the button at rest.
 */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-5">
        <StateGrid
          columns={['Default', 'Hover', 'Pressed', 'Focus', 'Disabled', 'Busy']}
          rows={ROWS.map((row) => ({
            label: row.label,
            cells: STATES.map((state) => (
              <StateButton
                key={state}
                variant={row.variant}
                label={row.text}
                busyLabel={row.busy}
                state={state}
              />
            )),
          }))}
        />
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button>
              <Plus />
              New entry
            </Button>
            <Button variant="ghost">
              <RefreshCw />
              Re-check
            </Button>
            <Button variant="ghost" size="icon" aria-label="More actions">
              <MoreHorizontal />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Close">
              <X />
            </Button>
          </div>
        </div>
      </div>
    </ThemePair>
  ),
};

/**
 * A disabled button that says why in a caption: the label and icon dim, the
 * caption keeps its muted ink at full strength so it stays readable.
 */
export const Captioned: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled caption="On your Mac">
          <Plus />
          Choose a folder…
        </Button>
        <Button variant="ghost" disabled caption="On your Mac">
          Import
        </Button>
      </div>
    </ThemePair>
  ),
};

/** The phone's full-width touch button, drawn at the phone column's width. */
export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <Button size="touch">Pair this device</Button>
      </PhoneWidth>
    </ThemePair>
  ),
};

/** Other variants and sizes the app uses, not drawn on the sheet. */
export const OtherVariants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="default" />
      <Button {...args} variant="secondary" />
      <Button {...args} variant="outline" />
      <Button {...args} variant="ghost" />
      <Button {...args} variant="link" />
      <Button {...args} variant="destructive" />
      <Button {...args} variant="update" />
    </div>
  ),
};
