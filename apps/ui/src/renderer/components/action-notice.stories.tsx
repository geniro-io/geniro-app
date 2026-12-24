import type { Meta, StoryObj } from '@storybook/react-vite';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { type JSX, useEffect } from 'react';

import { ThemePair } from '../__stories__/sheet';
import {
  ActionNotice,
  type ActionNoticeInput,
  CoveringNoticeHost,
  NoticeHost,
  NoticeHostProvider,
  useNotice,
} from './action-notice';
import { FloatingWindow } from './floating-window';

/** Long enough that the notice stays for the screenshot; setTimeout tops out near 24.8 days. */
const STAYS_OPEN_MS = 2_000_000_000;

const meta = {
  title: 'Components/ActionNotice',
  component: ActionNotice,
  args: {
    icon: <RotateCcw />,
    title: '6 entries forgotten',
    detail: 'Memory · restorable under Forgotten',
    action: { label: 'Undo', onAction: () => {} },
    durationMs: STAYS_OPEN_MS,
    onDismiss: () => {},
  },
} satisfies Meta<typeof ActionNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** The bottom-centre notice over the page, in both themes. */
export const Sheet: Story = {
  render: (args) => (
    <ThemePair>
      <div className="flex justify-center">
        <ActionNotice {...args} />
      </div>
    </ThemePair>
  ),
};

const PAGE_NOTICE: ActionNoticeInput = {
  icon: <RotateCcw />,
  title: '6 entries forgotten',
  detail: 'Memory · restorable under Forgotten',
  action: { label: 'Undo', onAction: () => {} },
  durationMs: STAYS_OPEN_MS,
};

function NoticeOverPage(): JSX.Element {
  const notices = useNotice();
  useEffect(() => {
    notices.show(PAGE_NOTICE);
  }, [notices]);
  return (
    <div className="relative h-[220px] w-[520px] bg-background p-4 text-foreground">
      <p className="m-0 text-muted-foreground">
        The page under the notice stays where it is.
      </p>
      <NoticeHost />
    </div>
  );
}

/** The notice the page hosts, bottom-centre over a page area, in both themes. */
export const OverPage: Story = {
  render: () => (
    <ThemePair surface="page">
      <NoticeHostProvider>
        <NoticeOverPage />
      </NoticeHostProvider>
    </ThemePair>
  ),
};

const CHAT_NOTICE: ActionNoticeInput = {
  icon: <CircleAlert />,
  title: 'Could not run the thread again',
  detail: 'The chat is still working on another message.',
  durationMs: STAYS_OPEN_MS,
};

function NoticeOverPhoneChat({ held }: { held: boolean }): JSX.Element {
  const notices = useNotice();
  useEffect(() => {
    notices.show(CHAT_NOTICE);
  }, [notices]);
  return (
    <div className="relative h-[calc(100vh-var(--tab-bar-height))] w-full bg-background text-foreground">
      <NoticeHost />
      <FloatingWindow
        label="Manager chat"
        title="Manager"
        open
        phone
        onClose={() => undefined}>
        <div className="flex-1 overflow-y-auto p-4 text-sm">
          {Array.from({ length: 30 }, (_, index) => (
            <p key={index} className="py-1">
              Message {index + 1} of the conversation.
            </p>
          ))}
        </div>
        <div className="m-3 rounded-lg border border-border bg-background p-3 text-sm text-muted-foreground">
          What should your threads do?
        </div>
        {held ? <CoveringNoticeHost /> : null}
      </FloatingWindow>
    </div>
  );
}

/** A window that fills a phone holds the notice itself, clear of its message box. */
export const OverPhoneChat: StoryObj<{ held: boolean }> = {
  args: { held: true },
  parameters: { layout: 'fullscreen' },
  render: ({ held }) => (
    <NoticeHostProvider>
      <NoticeOverPhoneChat held={held} />
    </NoticeHostProvider>
  ),
};
