import { Eye } from 'lucide-react';
import { useContext } from 'react';

import { EventRow } from '../components/transcript-card';
import { Spinner } from '../components/ui/spinner';
import { plural } from '../plural';
import type { BlockStatus } from './block-shell';
import { isGeniroListAgentsCall } from './geniro-tool';
import { RunAgentsContext } from './run-agents-context';
import { answerValueOf } from './script-describe';
import { recordOf, resultTextOf, toolCallArgsOf } from './tool-result-text';
import type { ToolPair } from './transcript-groups';
import { payloadString } from './transcript-payload';

/** What a `list_agents` call asked and how many agents it was answered with. */
export interface ListAgentsEntry {
  query: string | null;
  /** Null until answered, or where the answer holds no list. */
  count: number | null;
}

export function listAgentsEntryOf(pair: ToolPair): ListAgentsEntry | null {
  const name = payloadString(pair.call.payload, 'name') ?? '';
  if (!isGeniroListAgentsCall(name, pair.call.runId)) {
    return null;
  }
  const query = toolCallArgsOf(pair.call.payload)?.query;
  const listed = recordOf(
    answerValueOf(resultTextOf(recordOf(pair.result?.payload)?.result)),
  )?.agents;
  return {
    query: typeof query === 'string' && query.trim() !== '' ? query : null,
    count: Array.isArray(listed) ? listed.length : null,
  };
}

/** The agent reading who there is to call, as one quiet line of the thread. */
export function ListAgentsRow({
  entry,
  status,
}: {
  entry: ListAgentsEntry;
  status: BlockStatus;
}): React.JSX.Element {
  const project = useContext(RunAgentsContext)?.projectName ?? null;
  const agents = project === null ? 'agents' : `agents of ${project}`;
  const subject =
    entry.query === null
      ? `the ${agents}`
      : `the ${agents} for “${entry.query}”`;
  return (
    <EventRow
      data-slot="list-agents-row"
      wrapOnPhone
      icon={status === 'running' ? <Spinner /> : <Eye aria-hidden="true" />}>
      <b>
        {status === 'running'
          ? 'Looking at'
          : status === 'error'
            ? 'Could not list'
            : 'Looked at'}
      </b>{' '}
      {status === 'running'
        ? `${subject}…`
        : status === 'error' || entry.count === null
          ? subject
          : `${subject}: ${plural(entry.count, 'agent', 'agents')}`}
    </EventRow>
  );
}
