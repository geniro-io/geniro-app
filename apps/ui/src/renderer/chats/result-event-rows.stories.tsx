import type { Meta, StoryObj } from '@storybook/react-vite';

import { KnowledgeToolRow } from './knowledge-tool-row';
import { MemoryToolRow } from './memory-tool-row';
import { MilestoneRow } from './milestone-row';
import { RunOutcomeRow } from './run-outcome-row';
import { StageChangeRow } from './stage-change-row';
import { TeamNoteRow } from './team-note-row';
import { ThreadOutcomeRow } from './thread-outcome-row';

/**
 * The transcript's event lines (docs/redesign sp-events): one quiet line each,
 * with the time at its end, drawn by the rows the transcript itself uses.
 */
function EventLines(): React.JSX.Element {
  return (
    <div className="flex w-[760px] max-w-full flex-col gap-[6px] rounded-card bg-card px-[16px] py-[12px] text-foreground">
      <MilestoneRow
        milestone={{
          kind: 'progress',
          text: 'found the cause: a new key on every attempt',
          nodeId: 'engineer',
          conversationId: null,
        }}
        author={null}
        time="15:09"
      />
      <MemoryToolRow
        status="done"
        entry={{
          tool: 'memory_save',
          title: 'Idempotency keys belong to the order',
          handle: 'm1507',
          outcome: 'saved',
          pending: false,
          note: null,
          similar: [],
          at: '15:11',
        }}
      />
      <KnowledgeToolRow
        status="done"
        entry={{
          tool: 'knowledge_read',
          handle: 'payment-worker-retries',
          rev: 3,
          documents: [
            {
              handle: 'payment-worker-retries',
              title: 'How the payment worker retries',
              whenToRead: null,
              level: null,
              reviewed: null,
            },
          ],
          changed: false,
          failure: null,
          at: '15:12',
        }}
      />
      <TeamNoteRow
        seq={14}
        author={null}
        time="15:14"
        note={{
          kind: 'decision',
          text: 'keep the key on the order',
          supersedes: null,
          nodeId: 'engineer',
          conversationId: null,
          callId: null,
        }}
      />
      <ThreadOutcomeRow
        author={null}
        time="15:40"
        outcome={{
          kind: 'success',
          summary: 'the failing spec passes',
          nodeId: 'engineer',
        }}
      />
      <RunOutcomeRow
        author={null}
        superseded={false}
        showRepo={false}
        recordedAt="2026-11-30T15:44:00"
        outcome={{
          prOwner: 'geniro-io',
          prRepo: 'geniro-app',
          prNumber: 482,
          prUrl: 'https://github.com/geniro-io/geniro-app/pull/482',
          draft: false,
          reviewRounds: 1,
          acceptance: 'accepted',
          questionsAsked: 0,
          summary: null,
          nodeId: 'engineer',
        }}
      />
      <StageChangeRow
        change={{
          action: 'complete',
          stageId: 'build',
          stageTitle: 'Build',
          next: 'review',
          text: '',
          rev: 4,
          by: { kind: 'user', via: 'desktop' },
        }}
        actor="You"
        nextTitle="Review"
        time="15:45"
      />
    </div>
  );
}

const meta = {
  title: 'Chats/ResultEventRows',
  component: EventLines,
} satisfies Meta<typeof EventLines>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Lines: Story = {};
