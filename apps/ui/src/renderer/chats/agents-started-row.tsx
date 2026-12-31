import { UsersRound } from 'lucide-react';
import { Fragment, useContext } from 'react';

import { AgentIdentityContext, agentShortName } from '../agent-identity';
import { EventRow } from '../components/transcript-card';
import type { AgentsStartedNote } from './system-row-view';

/** Agents the line names before it only counts them. */
const NAMED = 3;

/** The line saying which agents a chat started and, where no card asked, in whose words. */
export function AgentsStartedRow({
  started: { agents, words },
}: {
  started: AgentsStartedNote;
}): React.JSX.Element {
  const identities = useContext(AgentIdentityContext);
  const joint = (at: number): string =>
    at === 0 ? ' ' : at < agents.length - 1 ? ', ' : ' and ';
  return (
    <div data-slot="agents-started-row" className="flex min-w-0 flex-col">
      <EventRow wraps icon={<UsersRound aria-hidden="true" />}>
        Started
        {agents.length > NAMED
          ? ` ${agents.length} agents`
          : agents.map(({ launchId, name, agent }, at) => (
              <Fragment key={launchId}>
                {joint(at)}
                <b>{name}</b>
                {` on ${agentShortName(identities, agent)}`}
              </Fragment>
            ))}
        .
      </EventRow>
      {words === null ? null : (
        <p
          data-slot="agents-started-words"
          title={words}
          className="m-0 truncate pl-[22px] text-[12px] leading-[16px] text-muted-foreground max-sm:text-[13px] max-sm:leading-[18px]">
          {`You asked: “${words}”`}
        </p>
      )}
    </div>
  );
}
