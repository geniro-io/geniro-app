import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import {
  LibraryHeader,
  LibraryImportAction,
  LibraryNewButton,
  type LibraryTab,
} from './library-header';
import { useOwnLiveValue } from './live-value';
import { SearchField } from './search-panel';

const actions = (
  <>
    <LibraryImportAction menuLabel="Agents actions" onImport={() => {}} />
    <LibraryNewButton label="New agent" onPress={() => {}} />
  </>
);

function Header({ search = false }: { search?: boolean }): React.JSX.Element {
  const [tab, setTab] = useState<LibraryTab>('agents');
  const query = useOwnLiveValue('');
  return (
    <LibraryHeader
      tab={tab}
      onTab={setTab}
      actions={actions}
      search={
        search ? (
          <SearchField
            query={query}
            label="Search agents"
            placeholder="Search agents"
            className="w-[200px] max-sm:w-full"
          />
        ) : undefined
      }
    />
  );
}

const meta = {
  title: 'Components/LibraryHeader',
  component: LibraryHeader,
  args: { tab: 'agents', onTab: () => {}, actions },
} satisfies Meta<typeof LibraryHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => (
    <div className="w-[880px]">
      <Header search />
    </div>
  ),
};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[760px]">
      <div className="flex flex-col gap-4">
        <Header />
        <Header search />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Header search />
    </PhoneWidth>
  ),
};
