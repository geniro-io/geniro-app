import type { Meta, StoryObj } from '@storybook/react-vite';

import { LiveInput, LiveTextarea } from './live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from './live-value';

function LiveTextFieldsDemo({
  initialTitle = '',
  initialBody = '',
}: {
  initialTitle?: string;
  initialBody?: string;
}): React.JSX.Element {
  const title = useOwnLiveValue(initialTitle);
  const body = useOwnLiveValue(initialBody);
  const words = useLiveValueFact(
    body,
    (text) => text.split(/\s+/).filter(Boolean).length,
  );
  return (
    <div className="flex w-96 flex-col gap-[8px]">
      <LiveInput aria-label="Title" placeholder="Title" text={title} />
      <LiveTextarea aria-label="Body" placeholder="Body" text={body} />
      <p className="type-meta text-hint">{words} words</p>
    </div>
  );
}

const meta = {
  title: 'Components/LiveTextFields',
  component: LiveTextFieldsDemo,
} satisfies Meta<typeof LiveTextFieldsDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: {} };

export const WithText: Story = {
  args: {
    initialTitle: 'Fix the login redirect loop',
    initialBody: 'The sign-in page sends users back to itself after login.',
  },
};
