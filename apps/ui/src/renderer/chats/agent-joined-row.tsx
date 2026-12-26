import { Bot } from 'lucide-react';
import { useContext } from 'react';

import { MemberAvatar } from '../components/member-avatar';
import { EventRow } from '../components/transcript-card';
import { RunAgentsContext, SavedAgentsContext } from './run-agents-context';
import type { AgentJoinedNote } from './system-row-view';

/** The line saying a saved agent joined the run or was taken out of it. */
export function AgentJoinedRow({
  message,
  joined,
}: {
  /** The daemon's sentence, which opens with the agent's name. */
  message: string;
  joined: AgentJoinedNote;
}): React.JSX.Element {
  const saved = useContext(SavedAgentsContext);
  const run = useContext(RunAgentsContext);
  const agent = saved.find((entry) => entry.id === joined.agentId);
  const member = run?.members.find((entry) => entry.id === joined.memberId);
  const name = member?.name ?? agent?.agent.name ?? null;
  const callable =
    run?.joined.get(joined.memberId)?.callable ?? agent?.callable ?? true;
  return (
    <EventRow
      data-slot="agent-joined-row"
      data-phase={joined.phase}
      wraps
      className="items-start"
      icon={
        <span className="flex h-[19px] items-center">
          {name === null ? (
            <Bot aria-hidden="true" />
          ) : (
            <MemberAvatar
              name={name}
              avatar={member?.avatar ?? agent?.agent.avatar}
              colorKey={member?.id ?? agent?.id}
              size={20}
            />
          )}
        </span>
      }>
      {name !== null && message.startsWith(name) ? (
        <>
          <b>{name}</b>
          {message.slice(name.length)}
        </>
      ) : (
        message
      )}
      .
      {joined.phase === 'left'
        ? null
        : run?.savedTeam === true || callable
          ? ' Everyone in this chat can call this agent.'
          : ' Only the chat can call this agent.'}
    </EventRow>
  );
}
