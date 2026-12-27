import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import {
  LibraryHeader,
  LibraryImportAction,
  LibraryNewButton,
} from './library-header';
import { useOwnLiveValue } from './live-value';
import { SearchField } from './search-panel';
import { SectionNavContext } from './section-nav';

const actions = (
  <>
    <LibraryImportAction menuLabel="Agents actions" onImport={() => {}} />
    <LibraryNewButton label="New agent" onPress={() => {}} />
  </>
);

function Header({ search = false }: { search?: boolean }): React.JSX.Element {
  const [tab, setTab] = useState<'agents' | 'teams'>('agents');
  const query = useOwnLiveValue('');
  return (
    <SectionNavContext.Provider
      value={{
        onNavigate: (view) => {
          if (view === 'agents' || view === 'teams') {
            setTab(view);
          }
        },
        counts: { knowledge: 2 },
        details: {},
      }}>
      <LibraryHeader
        view={tab}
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
    </SectionNavContext.Provider>
  );
}

const meta = {
  title: 'Components/LibraryHeader',
  component: LibraryHeader,
  args: { view: 'agents', actions },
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
