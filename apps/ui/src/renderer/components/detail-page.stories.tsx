import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { DetailPage } from './detail-page';
import { ErrorBanner } from './error-banner';
import { Button } from './ui/button';

const meta = {
  title: 'Components/DetailPage',
  component: DetailPage,
  args: {
    slot: 'detail-page',
    label: 'Morning dependency check',
    back: 'Scheduled',
    title: 'Morning dependency check',
    active: false,
    actions: (
      <>
        <Button variant="secondary">Pause</Button>
        <Button>Run now</Button>
      </>
    ),
    side: <p className="text-[13px] text-muted-foreground">Its details</p>,
    onClose: () => undefined,
    children: (
      <>
        <h2 className="text-[20px]/[27px] font-semibold">
          Morning dependency check
        </h2>
        <p className="text-[13.5px]">
          Run the test suite and open a task for anything that needs a person.
        </p>
      </>
    ),
  },
} satisfies Meta<typeof DetailPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sheet: Story = {
  render: (args) => (
    <ThemePair surface="page" className="flex h-[320px] w-[860px]">
      <DetailPage {...args} />
    </ThemePair>
  ),
};

/** Under 760px the details stand below. */
export const Narrow: Story = {
  render: (args) => (
    <ThemePair surface="page" className="flex h-[320px] w-[480px]">
      <DetailPage {...args} />
    </ThemePair>
  ),
};

export const WithStatus: Story = {
  render: (args) => (
    <ThemePair surface="page" className="flex h-[320px] w-[860px]">
      <DetailPage
        {...args}
        mark={
          <span className="font-mono text-[12px] text-hint">WEB-44</span>
        }
        status={
          <ErrorBanner
            message="The change was not saved."
            onDismiss={() => undefined}
          />
        }
      />
    </ThemePair>
  ),
};
