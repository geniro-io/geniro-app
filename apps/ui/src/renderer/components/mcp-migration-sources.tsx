import type {
  McpMoveSourceEntry,
  McpMoveSources,
} from './mcp-migration-groups';
import { QuickFilters } from './quick-filters';
import { Tag } from './ui/tag';
import { cn } from './ui/utils';

function SourceButton({
  entry,
  on,
  sub = false,
  onSelect,
  tag,
}: {
  entry: McpMoveSourceEntry;
  on: boolean;
  sub?: boolean;
  onSelect: (key: string) => void;
  tag?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={entry.label}
      onClick={() => onSelect(entry.key)}
      className={cn(
        'flex w-full min-w-0 items-center gap-[8px] rounded-lg py-[6px] pr-[8px] text-left text-[13px] transition-colors duration-fast ease-standard focus-outline-inset',
        sub ? 'pl-[18px]' : 'pl-[8px]',
        on
          ? 'bg-accent font-medium text-foreground'
          : 'text-muted-foreground is-hover:bg-card is-hover:text-foreground',
      )}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-[6px]">
          <span className="min-w-0 truncate">{entry.label}</span>
          {tag === undefined ? null : <Tag>{tag}</Tag>}
        </span>
        {entry.toMove > 0 && sub ? (
          <span
            data-slot="mcp-migration-source-to-move"
            className="text-[11.5px] font-normal text-hint">
            {entry.toMove + ' to move'}
          </span>
        ) : null}
      </span>
      <span
        data-slot="mcp-migration-source-count"
        className="shrink-0 text-[12px] font-normal text-hint tabular-nums">
        {entry.found}
      </span>
    </button>
  );
}

function GroupLabel({ children }: { children: string }): React.JSX.Element {
  return (
    <div className="truncate px-[8px] pt-[10px] pb-[2px] text-[11.5px] font-semibold text-hint">
      {children}
    </div>
  );
}

/**
 * Where the servers were found: every profile, then each CLI with its
 * profiles, then the folders — each with how many servers it lists and how
 * many of those can move. A press shows only that source's servers. Below
 * `sm` the same choices are one row of filters.
 */
export function McpMigrationSources({
  sources,
  value,
  onSelect,
  unreadable,
}: {
  sources: McpMoveSources;
  value: string;
  onSelect: (key: string) => void;
  /** Why a CLI's settings could not be read, one line each. */
  unreadable: readonly string[];
}): React.JSX.Element {
  const flat = [
    sources.all,
    ...sources.clis.flatMap((cli) =>
      cli.profiles.map((profile) => ({
        ...profile,
        label: cli.cli + ' · ' + profile.label,
      })),
    ),
    ...sources.folders.map((folder) => ({
      ...folder,
      label: folder.label + ' folder',
    })),
  ];
  return (
    <>
      <QuickFilters
        label="Where they were found"
        className="shrink-0 border-b border-border px-[12px] py-[8px] sm:hidden"
        filters={flat.map((entry) => ({
          id: entry.key,
          label: entry.label,
          count: entry.found,
        }))}
        value={value}
        onSelect={onSelect}
      />
      <nav
        aria-label="Where they were found"
        className="flex w-[236px] shrink-0 flex-col gap-[2px] overflow-y-auto border-r border-border bg-sidebar p-[8px] max-sm:hidden">
        <h3 className="px-[8px] pt-[4px] pb-[6px] text-[12px] font-semibold text-muted-foreground">
          Where they were found
        </h3>
        <SourceButton
          entry={sources.all}
          on={value === sources.all.key}
          onSelect={onSelect}
        />
        {sources.clis.map((cli) => (
          <div key={cli.cli} className="flex flex-col gap-[2px]">
            <GroupLabel>{cli.cli}</GroupLabel>
            {cli.profiles.map((profile) => (
              <SourceButton
                key={profile.key}
                entry={profile}
                on={value === profile.key}
                sub
                onSelect={onSelect}
              />
            ))}
          </div>
        ))}
        {sources.folders.length === 0 ? null : (
          <div className="flex flex-col gap-[2px]">
            <GroupLabel>Project folders</GroupLabel>
            {sources.folders.map((folder) => (
              <SourceButton
                key={folder.key}
                entry={folder}
                on={value === folder.key}
                sub
                tag={folder.noProject ? 'no project' : undefined}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
        {unreadable.length === 0 ? null : (
          <div className="mt-auto flex flex-col gap-[4px] px-[8px] pt-[12px]">
            {unreadable.map((reason) => (
              <p
                key={reason}
                data-slot="mcp-unreadable"
                className="text-[11.5px] text-hint">
                {reason}
              </p>
            ))}
          </div>
        )}
      </nav>
    </>
  );
}
