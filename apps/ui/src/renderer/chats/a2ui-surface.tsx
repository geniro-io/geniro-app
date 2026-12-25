import { PanelsTopLeft } from 'lucide-react';
import { useContext, useRef } from 'react';

import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { useFocusHandOff } from '../components/ui/return-focus';
import { PressStatus, SurfaceBody } from './a2ui-components';
import type { SurfaceRow } from './a2ui-payload';
import {
  type SurfaceHost,
  SurfaceHostContext,
  useSurface,
} from './use-surface';

export function SurfaceCard({ row }: { row: SurfaceRow }): React.JSX.Element {
  const host = useContext(SurfaceHostContext);
  return (
    <div data-slot="surface-card" className="min-w-0">
      {host === null ? (
        <>
          <SurfaceTitle title={row.title ?? 'Card'} />
          <p className="m-0 text-xs text-muted-foreground">
            This card opens in its chat.
          </p>
        </>
      ) : (
        <LiveSurface
          host={host}
          surfaceId={row.surfaceId}
          title={row.title ?? 'Card'}
        />
      )}
    </div>
  );
}

function SurfaceTitle({ title }: { title: string }): React.JSX.Element {
  return (
    <div className="mb-2 flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-foreground">
      <PanelsTopLeft aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 break-words">{title}</span>
    </div>
  );
}

function LiveSurface({
  host,
  surfaceId,
  title,
}: {
  host: SurfaceHost;
  surfaceId: string;
  title: string;
}): React.JSX.Element {
  const state = useSurface(host, surfaceId);
  const { surface, error, reading, retry } = state;
  if (surface === null) {
    return error === null ? (
      <div className="h-16 animate-pulse rounded-lg bg-muted" />
    ) : (
      <UnreadSurface
        title={title}
        error={error}
        reading={reading}
        onRetry={retry}
      />
    );
  }
  const removed = surface.removed;
  return (
    <Card
      data-slot="surface-body"
      data-removed={removed ? 'true' : undefined}
      className="relative gap-0 p-3">
      <SurfaceTitle title={title} />
      <div inert={removed} className={removed ? 'opacity-60' : undefined}>
        <SurfaceBody surface={surface} state={state} inert={removed} />
        <PressStatus surface={surface} state={state} />
      </div>
      {removed ? (
        <p className="m-0 mt-2 text-xs text-muted-foreground">
          Card removed by the agent
        </p>
      ) : null}
      {error === null ? null : (
        // Over the title line, so the card under a finger keeps its height.
        <div
          role="status"
          data-slot="surface-stale"
          title={error}
          className="absolute top-[6px] right-[6px] flex items-center rounded-control bg-popover pl-[8px] text-[12px] text-foreground shadow-panel-md">
          Not up to date
          <RetryRead reading={reading} onRetry={retry} />
        </div>
      )}
    </Card>
  );
}

function RetryRead({
  reading,
  onRetry,
}: {
  reading: boolean;
  onRetry: () => void;
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement | null>(null);
  useFocusHandOff(ref);
  return (
    <Button
      ref={ref}
      type="button"
      variant="link"
      size="sm"
      className="shrink-0 px-[8px] text-[12px] underline"
      busy={reading}
      onClick={onRetry}>
      Retry
    </Button>
  );
}

/** A card that could not be read, in the box its loading state holds. */
function UnreadSurface({
  title,
  error,
  reading,
  onRetry,
}: {
  title: string;
  error: string;
  reading: boolean;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <div
      role="alert"
      data-slot="surface-unread"
      className="flex h-16 items-center gap-[4px] rounded-lg bg-muted pr-[4px] pl-[12px]">
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate text-[13px] text-foreground" title={title}>
          Couldn’t load “{title}”
        </p>
        <p
          className="m-0 truncate text-[12px] text-muted-foreground"
          title={error}>
          {error}
        </p>
      </div>
      <RetryRead reading={reading} onRetry={onRetry} />
    </div>
  );
}
