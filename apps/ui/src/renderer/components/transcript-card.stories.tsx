import type { Meta, StoryObj } from '@storybook/react-vite';
import { Flag, MessageCircleQuestion, Users } from 'lucide-react';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import {
  EventRow,
  ReceiptRow,
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
  TranscriptCardHeader,
} from './transcript-card';
import { Button } from './ui/button';

const meta = {
  title: 'Components/TranscriptCard',
  component: TranscriptCard,
  args: { children: null },
} satisfies Meta<typeof TranscriptCard>;

export default meta;
type Story = StoryObj<typeof meta>;

function Receipt(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <ReceiptRow
      outcome="yes"
      verb="You approved"
      detail="pnpm db:migrate — in atlas-web"
      time="15:31"
      open={open}
      onToggle={() => setOpen((value) => !value)}>
      <TranscriptCard>
        <TranscriptCardHeader title="Run a command" />
      </TranscriptCard>
    </ReceiptRow>
  );
}

export const Kinds: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[520px] flex-col gap-3">
        <TranscriptCard needsYou>
          <TranscriptCardHeader
            icon={<MessageCircleQuestion />}
            title="Mira asks"
            meta="1 question"
          />
          <TranscriptCardBody>
            Which fix should the login redirect take?
          </TranscriptCardBody>
          <TranscriptCardFooter>
            <Button size="sm">Send answer</Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive">
              Decline
            </Button>
          </TranscriptCardFooter>
        </TranscriptCard>
        <TranscriptCard>
          <TranscriptCardHeader
            icon={<Users />}
            title="Team activity"
            meta="2 calls · 1 running"
          />
        </TranscriptCard>
        <EventRow icon={<Flag />} time="15:02">
          Milestone · <b>Reproduced the double charge</b>
        </EventRow>
        <div className="w-[280px]">
          <EventRow
            icon={<Flag />}
            time="15:04"
            result={
              <span className="text-warning">· nothing new written</span>
            }>
            <b>Already in release-checklist-for-staging-and-production</b>
          </EventRow>
        </div>
        <div className="w-[280px]">
          <EventRow
            icon={<Flag />}
            time="15:05"
            wraps
            result={
              <span className="text-destructive">
                {' · '}near-duplicate of an existing entry
              </span>
            }>
            Memory not saved — <b>Staging smoke checklist before a release</b>
          </EventRow>
        </div>
        <ReceiptRow
          outcome="no"
          verb="You didn’t allow"
          detail="rm -rf dist"
          time="15:20"
        />
        <Receipt />
      </div>
    </ThemePair>
  ),
};
