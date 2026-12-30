import { Row } from '../components/ui/row';
import { SINGLE_SERIES } from './charts/chart-theme';
import { formatPercent } from './stats-format';

/** A row's part of a whole, 0 to 1, as a bar with its percentage. */
export function ShareBar({ share }: { share: number }): React.JSX.Element {
  return (
    <Row gap={2}>
      <div className="h-[6px] min-w-0 grow overflow-hidden rounded-[3px] bg-foreground/5">
        <i
          data-slot="share-bar"
          style={{
            width: `${share > 0 ? Math.max(share * 100, 2) : 0}%`,
            backgroundColor: SINGLE_SERIES.bar,
          }}
          className="block h-full rounded-[3px]"
        />
      </div>
      <span className="w-[38px] shrink-0 text-right text-[12px] text-muted-foreground tabular-nums max-sm:text-[13px]">
        {formatPercent(share * 100)}
      </span>
    </Row>
  );
}
