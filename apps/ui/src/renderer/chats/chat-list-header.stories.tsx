import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import type { ActivityPreset } from './activity-window';
import { ChatListHeader } from './chat-list-header';
import { ChatListMenu, type ChatListShow } from './chat-list-menu';
import { NewChatButton } from './new-chat-button';

const meta = {
  title: 'Chats/ChatListHeader',
  component: ChatListHeader,
} satisfies Meta<typeof ChatListHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

const PROJECTS = [
  { id: 'p-api', name: 'acme-api' },
  { id: 'p-web', name: 'acme-web' },
];

function Header({
  initial = 'all',
  project = null,
  cardShown = true,
  failed = false,
}: {
  initial?: ChatListShow;
  project?: string | null;
  cardShown?: boolean;
  failed?: boolean;
}): React.JSX.Element {
  const list = useRef<HTMLUListElement>(null);
  const [show, setShow] = useState(initial);
  const [preset, setPreset] = useState<ActivityPreset>('any');
  const [projectId, setProjectId] = useState(project);
  const [shown, setShown] = useState(cardShown);
  return (
    <div className="w-[280px] bg-sidebar">
      <ChatListHeader
        list={list}
        menu={
          <ChatListMenu
            show={show}
            onShow={setShow}
            waitingCount={failed ? null : 4}
            waitingFailed={failed}
            workingCount={2}
            preset={preset}
            onWindowChange={setPreset}
            projects={PROJECTS}
            projectId={projectId}
            onProjectChange={setProjectId}
            onReset={() => {
              setShow('all');
              setPreset('any');
              setProjectId(null);
            }}
            card={{ shown, onChange: setShown }}
            onNewGroup={() => undefined}
            onContinueSession={() => undefined}
          />
        }
        newChat={
          <NewChatButton
            configs={[]}
            library={{ agents: [], teams: [], projects: [] }}
            onNewChat={() => undefined}
            onApply={() => undefined}
            onCreate={() => undefined}
            onManage={() => undefined}
          />
        }
      />
      <ul ref={list} />
    </div>
  );
}

export const States: Story = {
  args: {} as never,
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <Header />
        <Header initial="waiting" />
        <Header initial="archive" project="p-web" />
        <Header cardShown={false} />
        <Header failed />
      </div>
    </ThemePair>
  ),
};
