import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, StateGrid, ThemePair } from '../__stories__/sheet';
import { FileSourceView } from './file-source-view';

const CODE = [
  "import { readFile } from 'node:fs/promises';",
  '',
  'export async function report(path: string): Promise<string> {',
  "  const text = await readFile(path, 'utf8');",
  '  return text.trim(); // a long comment that wraps inside its own row, its number staying beside it',
  '}',
].join('\n');

const JSON_TEXT = JSON.stringify(
  { name: 'report', checks: [1, 2, 3], ok: true },
  null,
  2,
);

const LOG = Array.from(
  { length: 12 },
  (_, index) =>
    `2026-12-17T10:${String(index).padStart(2, '0')}:00Z info step ${index} done`,
).join('\n');

const meta = {
  title: 'Components/FileSourceView',
  component: FileSourceView,
  parameters: { layout: 'padded' },
  args: { text: CODE, language: 'typescript' },
} satisfies Meta<typeof FileSourceView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Code, JSON and a plain log, in both themes; the phone column wraps long lines in their rows. */
export const States: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Source']}
        rows={[
          {
            label: 'Code',
            cells: [
              <FileSourceView key="code" text={CODE} language="typescript" />,
            ],
          },
          {
            label: 'JSON',
            cells: [
              <FileSourceView key="json" text={JSON_TEXT} language="json" />,
            ],
          },
          {
            label: 'Log',
            cells: [<FileSourceView key="log" text={LOG} language={null} />],
          },
          {
            label: 'Phone',
            cells: [
              <PhoneWidth key="phone">
                <FileSourceView text={CODE} language="typescript" />
              </PhoneWidth>,
            ],
          },
        ]}
      />
    </ThemePair>
  ),
};
