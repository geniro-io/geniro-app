import { McpServerRow } from '../components/mcp-server-row';
import { Button } from '../components/ui/button';
import type { McpOverviewTracker } from './use-mcp-overview';

/** The issue trackers Geniro can add by itself, each with its Connect, as rows of a list. One already added stands among the connections instead. */
export function TrackerRows({
  trackers,
  connecting,
  onConnect,
}: {
  trackers: readonly McpOverviewTracker[];
  /** The one being added now. */
  connecting: McpOverviewTracker['kind'] | null;
  onConnect: (kind: McpOverviewTracker['kind']) => void;
}): React.JSX.Element {
  return (
    <>
      {trackers.map(({ kind, title }) => (
        <McpServerRow
          key={kind}
          slot="tracker-row"
          data={{ 'data-tracker': kind }}
          name={title}
          tracker={kind}
          tone="unknown"
          word="Not connected"
          note={`Tasks from ${title} on your board`}
          inline
          fix={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              busy={connecting === kind}
              disabled={connecting !== null && connecting !== kind}
              aria-label={`Connect ${title}`}
              title={`Add ${title} and sign in to it in your browser`}
              onClick={() => onConnect(kind)}>
              Connect
            </Button>
          }
        />
      ))}
    </>
  );
}
