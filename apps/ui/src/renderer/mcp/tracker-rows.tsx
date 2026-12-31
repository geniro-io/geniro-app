import { McpServerIcon } from '../components/mcp-server-icon';
import { SettingsGroup } from '../components/settings-group';
import { SettingsList } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import type { McpOverviewTracker } from './use-mcp-overview';

/** The issue trackers Geniro can add by itself, each with its Connect. One already added stands among the connections instead. */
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
    <SettingsGroup title="Issue trackers">
      <SettingsList>
        {trackers.map(({ kind, title }) => (
          <li
            key={kind}
            data-slot="tracker-row"
            data-tracker={kind}
            className="flex min-h-[54px] min-w-0 items-center gap-[12px] px-[14px] py-[8px]">
            <McpServerIcon name={kind} tracker={kind} />
            <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
              <span className="truncate text-[13px] leading-[18px] font-medium">
                {title}
              </span>
              <span className="truncate text-[12.5px] leading-[18px] text-muted-foreground">
                Tasks from {title} on your board
              </span>
            </span>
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
          </li>
        ))}
      </SettingsList>
    </SettingsGroup>
  );
}
