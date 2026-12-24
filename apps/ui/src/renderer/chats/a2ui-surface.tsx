import { PanelsTopLeft } from 'lucide-react';
import { useContext } from 'react';

import { Card } from '../components/ui/card';
import { SurfaceBody } from './a2ui-components';
import type { SurfaceRow } from './a2ui-payload';
import {
  type SurfaceHost,
  SurfaceHostContext,
  useSurface,
} from './use-surface';

export function SurfaceCard({ row }: { row: SurfaceRow }): React.JSX.Element {
  const host = useContext(SurfaceHostContext);
  return (
    <div
      data-slot="surface-card"
      data-jump-focus
      role="group"
      aria-label={row.title ?? 'Card'}
      tabIndex={-1}
      className="min-w-0 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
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
  const { surface, error } = state;
  if (surface === null) {
    return error === null ? (
      <div className="h-16 animate-pulse rounded-lg bg-muted" />
    ) : (
      <p className="m-0 text-xs text-destructive">{error}</p>
    );
  }
  const removed = surface.removed;
  return (
    <Card
      data-slot="surface-body"
      data-removed={removed ? 'true' : undefined}
      className="gap-0 p-3">
      <SurfaceTitle title={title} />
      <div inert={removed} className={removed ? 'opacity-60' : undefined}>
        <SurfaceBody surface={surface} state={state} inert={removed} />
      </div>
      {removed ? (
        <p className="m-0 mt-2 text-xs text-muted-foreground">
          Card removed by the agent
        </p>
      ) : null}
      {error === null ? null : (
        <p className="m-0 mt-2 text-xs text-destructive">{error}</p>
      )}
    </Card>
  );
}
