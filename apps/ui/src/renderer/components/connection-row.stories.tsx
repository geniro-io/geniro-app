import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ConnectionLine, LockedSwitch } from './connection-row';
import { Button } from './ui/button';
import { Switch } from './ui/switch';

function Lines({ phone }: { phone: boolean }): React.JSX.Element {
  const shared = { marked: false, phone, bucket: 'working' };
  const control = (
    <Switch
      aria-label="Load it"
      checked
      onCheckedChange={() => undefined}
    />
  );
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      <ConnectionLine
        {...shared}
        id="figma"
        name="figma"
        tone="ok"
        words={[{ text: 'Every profile' }]}
        dim={false}
        control={control}>
        <p className="m-0">Details</p>
      </ConnectionLine>
      <ConnectionLine
        {...shared}
        id="notion"
        name="Notion"
        tone="sign_in"
        words={[
          { text: 'Sign in on Claude Acme', ink: 'attention' },
          { text: 'on Claude Work · Codex Work' },
        ]}
        dim={false}
        fix={
          <Button type="button" variant="secondary" size="sm">
            Sign in
          </Button>
        }
        control={control}>
        <p className="m-0">Details</p>
      </ConnectionLine>
      <ConnectionLine
        {...shared}
        id="jira"
        name="A connection with a name longer than its column"
        tone="unknown"
        words={[{ text: 'Off in Claude’s own settings' }]}
        dim
        control={<LockedSwitch reason="Off in Claude’s own settings" />}>
        <p className="m-0">Details</p>
      </ConnectionLine>
    </ul>
  );
}

const meta = {
  title: 'Components/ConnectionRow',
  component: Lines,
  args: { phone: false },
} satisfies Meta<typeof Lines>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[720px]">
        <Lines phone={false} />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Lines phone />
    </PhoneWidth>
  ),
};
