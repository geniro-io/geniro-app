import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronLeft } from 'lucide-react';

import { ThemePair } from '../../__stories__/sheet';
import { Button } from './button';
import { TitleLine } from './title-line';

function PhoneTitleBar({ width }: { width: number }): React.JSX.Element {
  return (
    <div
      className="flex items-start gap-[6px] pt-[10px] pr-[8px] pl-[4px]"
      style={{ width }}>
      <TitleLine>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back"
          className="-ml-[8px] size-touch">
          <ChevronLeft className="size-[20px]" />
        </Button>
      </TitleLine>
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <span className="text-[15px] leading-[22px] font-semibold">Atlas</span>
        <span className="text-[12px] text-muted-foreground">ATL · Saved</span>
      </div>
      <TitleLine className="ml-auto">
        <Button type="button" size="sm" variant="secondary">
          Change with chat
        </Button>
      </TitleLine>
    </div>
  );
}

const meta = {
  title: 'Primitives/TitleLine',
  component: TitleLine,
  args: { children: null },
} satisfies Meta<typeof TitleLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <PhoneTitleBar width={360} />,
};

/** A phone bar's ‹ and its action, each centred on the title line beside a two-line title, at 360px and at 320px. */
export const PhoneBar: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <PhoneTitleBar width={360} />
        <PhoneTitleBar width={320} />
      </div>
    </ThemePair>
  ),
};
