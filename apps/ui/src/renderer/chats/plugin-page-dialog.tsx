import { Puzzle } from 'lucide-react';

import type { ProfileColor } from '../../shared/contracts';
import { CoveringNoticeHost } from '../components/action-notice';
import { Dialog, VIEWER_HEADER_BUTTON_CLASS } from '../components/ui/dialog';
import { PaletteDot } from '../components/ui/palette-dot';
import { BrowserPaneContext } from './browser/browser-pane-context';
import { FramedPageEnd } from './framed-page-end';
import { PluginActions, type PluginActionsProps } from './plugin-actions';
import { PluginBody } from './plugin-body';
import { usePluginWant } from './use-plugin-runs';

/**
 * One plugin over the whole page, from its block in a chat or its row on the
 * command center. A second copy of the page with the same data: what was typed
 * into the block's own stays there.
 */
export function PluginPageDialog({
  block,
  project = null,
  offline = false,
  notice = null,
  onClose,
  ...actions
}: Omit<PluginActionsProps, 'onOpenLarge' | 'buttonClassName'> & {
  /** The project it stands by, outside a chat. */
  project?: { name: string; color: ProfileColor | null } | null;
  /** What happened to its place while it is open: another folder, or none. */
  notice?: string | null;
  onClose: () => void;
}): React.JSX.Element {
  usePluginWant(actions.runs, block.slug, 'data');
  return (
    <Dialog
      open
      onClose={onClose}
      fullScreen
      label={block.name}
      title={
        <div className="flex min-w-0 items-center gap-2">
          <Puzzle
            aria-hidden="true"
            className="size-[14px] shrink-0 text-muted-foreground"
          />
          <span
            className="min-w-0 truncate text-[14px] font-semibold"
            title={block.name}>
            {block.name}
          </span>
          {project === null ? null : (
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
              {project.color === null ? null : (
                <PaletteDot color={project.color} size="md" />
              )}
              <span className="truncate">{project.name}</span>
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center">
            <PluginActions
              {...actions}
              block={block}
              offline={offline}
              buttonClassName={VIEWER_HEADER_BUTTON_CLASS}
            />
          </span>
        </div>
      }>
      <div className="relative flex h-full min-h-0 flex-col">
        <CoveringNoticeHost />
        {notice === null ? null : (
          <p
            role="status"
            data-slot="plugin-page-notice"
            className="mx-4 mt-3 shrink-0 rounded-control bg-warning/10 px-[10px] py-[6px] text-[12.5px] text-foreground max-sm:mx-3">
            {notice}
          </p>
        )}
        {/* The dialog hides the chat's browser pane, so its links go to the system one. */}
        <BrowserPaneContext.Provider value={null}>
          {/* Another folder is another page: a question asked over the old one goes with it. */}
          <PluginBody
            key={block.folder}
            block={block}
            runs={actions.runs}
            offline={offline}
            large
            onReview={() =>
              actions.onOpenFile({
                kind: 'review',
                slug: block.slug,
                name: block.name,
              })
            }
          />
        </BrowserPaneContext.Provider>
        <FramedPageEnd />
      </div>
    </Dialog>
  );
}
