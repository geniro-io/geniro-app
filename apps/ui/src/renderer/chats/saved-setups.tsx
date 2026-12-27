import { Bookmark, ChevronRight, Ellipsis, SquareTerminal } from 'lucide-react';

import type { ProfileColor, RunConfig } from '../../shared/contracts';
import { Button } from '../components/ui/button';
import { chipVariants } from '../components/ui/chip';
import { PaletteDot } from '../components/ui/palette-dot';
import { cn } from '../components/ui/utils';
import { folderName, shortenPath } from './directory-select';

const SETUPS_SHOWN = 3;

const PHONE_ROW_CLASS =
  'flex min-h-[52px] w-full cursor-pointer items-center gap-[12px] border-t border-border px-[14px] text-left text-[16px] text-foreground transition-colors duration-fast ease-standard first:border-t-0 focus-outline-inset is-hover:bg-accent aria-pressed:bg-accent';

/**
 * The new-chat screen's saved setups under the field: the first three and the
 * way to all of them, chips on a Mac and a list on a phone. A press sets the
 * new chat up. With none saved, the way to go on with a chat from the terminal
 * stands in their place.
 */
export function SavedSetups({
  phone = false,
  configs,
  appliedId = null,
  colorOf,
  onApply,
  onManage,
  onContinueSession,
}: {
  phone?: boolean;
  configs: readonly RunConfig[];
  /** The setup the new chat was last set up from. */
  appliedId?: string | null;
  /** The colour of a project's group, by project id. */
  colorOf?: (projectId: string) => ProfileColor | undefined;
  onApply: (config: RunConfig) => void;
  /** Open the full list. */
  onManage: () => void;
  onContinueSession: () => void;
}): React.JSX.Element {
  if (configs.length === 0) {
    return (
      <div className="flex justify-center">
        <Button
          type="button"
          variant="ghost"
          className="text-muted-foreground max-sm:h-touch max-sm:text-[15px]"
          onClick={onContinueSession}>
          <SquareTerminal aria-hidden="true" />
          Continue a chat from terminal
        </Button>
      </div>
    );
  }
  const rows = configs.slice(0, SETUPS_SHOWN).map((config) => ({
    config,
    color: config.projectId ? colorOf?.(config.projectId) : undefined,
  }));
  const markOf = (color: ProfileColor | undefined): React.JSX.Element =>
    color === undefined ? (
      <Bookmark
        aria-hidden="true"
        className="size-[13px] shrink-0 max-sm:size-[18px] max-sm:text-muted-foreground"
      />
    ) : (
      <span className="flex shrink-0 items-center justify-center max-sm:w-[18px]">
        <PaletteDot color={color} size="sm" />
      </span>
    );
  if (phone) {
    return (
      <section aria-label="Saved setups" data-slot="saved-setups">
        <h3 className="m-0 px-[4px] pb-[6px] text-[13px] font-medium text-muted-foreground">
          Saved setups
        </h3>
        <div className="overflow-hidden rounded-[12px] bg-card shadow-[0_0_0_1px_var(--border)]">
          {rows.map(({ config, color }) => (
            <button
              key={config.id}
              type="button"
              data-slot="saved-setup"
              aria-pressed={config.id === appliedId}
              className={PHONE_ROW_CLASS}
              onClick={() => onApply(config)}>
              {markOf(color)}
              <span className="min-w-0 flex-1 truncate">{config.name}</span>
              <span className="max-w-[40%] shrink-0 truncate text-[14px] text-muted-foreground">
                {folderName(config.cwd)}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="size-[16px] shrink-0 text-hint"
              />
            </button>
          ))}
          <button
            type="button"
            data-slot="saved-setups-all"
            className={PHONE_ROW_CLASS}
            onClick={onManage}>
            <Ellipsis
              aria-hidden="true"
              className="size-[18px] shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1 truncate">All saved setups</span>
            <ChevronRight
              aria-hidden="true"
              className="size-[16px] shrink-0 text-hint"
            />
          </button>
        </div>
      </section>
    );
  }
  return (
    <section
      aria-label="Saved setups"
      data-slot="saved-setups"
      className="flex min-w-0 items-center justify-center gap-[6px]">
      {rows.map(({ config, color }) => (
        <button
          key={config.id}
          type="button"
          data-slot="saved-setup"
          title={`${config.name} · ${shortenPath(config.cwd)}`}
          aria-pressed={config.id === appliedId}
          className={cn(
            chipVariants({ interactive: true, look: 'suggestion' }),
            'shrink aria-pressed:text-foreground aria-pressed:shadow-[inset_0_0_0_1px_var(--foreground)]',
          )}
          onClick={() => onApply(config)}>
          {markOf(color)}
          <span className="min-w-0 truncate">{config.name}</span>
        </button>
      ))}
      <button
        type="button"
        data-slot="saved-setups-all"
        className={cn(chipVariants({ interactive: true }), 'h-[26px]')}
        onClick={onManage}>
        All saved setups
      </button>
    </section>
  );
}
