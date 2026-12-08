import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { CodeEditor } from './code-editor';

const JSON_TEXT = JSON.stringify(
  {
    command: 'npx',
    args: ['-y', 'acme-search-mcp'],
    env: { ACME_API_TOKEN: { secret: true }, ACME_REGION: 'eu' },
  },
  null,
  2,
);

function Editable({ initial }: { initial: string }): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <CodeEditor
      aria-label="Definition"
      language="json"
      value={value}
      onChange={setValue}
    />
  );
}

const meta = {
  title: 'Primitives/CodeEditor',
  component: CodeEditor,
  args: {
    value: JSON_TEXT,
    language: 'json',
    onChange: () => undefined,
  },
} satisfies Meta<typeof CodeEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Json: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[420px]">
        <Editable initial={JSON_TEXT} />
      </div>
    </ThemePair>
  ),
};

export const Empty: Story = {
  args: {
    value: '',
    placeholder: '{\n  "url": "https://mcp.example.com/mcp"\n}',
  },
};

export const Invalid: Story = { args: { invalid: true } };
