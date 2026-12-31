import { Button } from '../components/ui/button';
import { PaletteDot } from '../components/ui/palette-dot';
import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { shortenPath } from './directory-select';
import {
  PLUGIN_PART_PROBLEMS,
  type PluginPart,
  pluginPartKey,
} from './plugin-parts';

/**
 * Whose plugins the blocks under it are, and why there are none. It scrolls away
 * with them: held at the top it would cover the title of a block opened from the
 * line above the composer.
 */
export function PluginPartHead({
  part,
  first,
  offline = false,
}: {
  part: PluginPart;
  first: boolean;
  offline?: boolean;
}): React.JSX.Element | null {
  const { heading, problem, folder } = part;
  if (heading === null && problem === null) {
    return null;
  }
  return (
    <>
      {heading === null ? null : (
        <div
          data-slot="plugin-part-head"
          data-plugin-key={pluginPartKey(part)}
          className={cn(
            'flex h-[34px] items-center gap-[8px] border-b border-border px-[14px] text-[12px]',
            !first && 'border-t',
          )}>
          {heading.color === null ? (
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-muted-foreground"
            />
          ) : (
            <PaletteDot color={heading.color} size="sm" />
          )}
          <span
            title={heading.name}
            className="min-w-0 truncate font-medium text-foreground">
            {heading.name}
          </span>
        </div>
      )}
      {problem === null ? null : (
        <Row
          data-slot="plugin-part-problem"
          className="min-h-row gap-[8px] px-[14px] text-[12px]">
          <RowText className="text-muted-foreground" title={folder}>
            {problem === 'unread'
              ? `Its plugins ${PLUGIN_PART_PROBLEMS.unread}`
              : folder === ''
                ? 'No plugin runs here: this chat has no folder on your Mac.'
                : `Folder not found: ${shortenPath(folder)}`}
          </RowText>
          {problem === 'unread' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={offline}
              onClick={part.refresh}>
              Retry
            </Button>
          ) : null}
        </Row>
      )}
    </>
  );
}
