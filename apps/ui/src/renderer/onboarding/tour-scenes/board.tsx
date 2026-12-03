import { Zap } from 'lucide-react';
import { useContext } from 'react';

import {
  Cue,
  Muted,
  SceneFrame,
  SceneFrameContext,
  SceneLine,
  ScenePill,
} from './scene-parts';

export const BOARD_CUES: readonly number[] = [900, 2100, 3300];

const COLUMNS = ['To do', 'In progress', 'In review', 'Done'] as const;

export function BoardScene(): React.JSX.Element {
  const column = Math.min(useContext(SceneFrameContext), COLUMNS.length - 1);
  return (
    <SceneFrame>
      <SceneLine>
        <ScenePill>
          <Zap aria-hidden="true" className="size-[11px]" />
          Autopilot
        </ScenePill>
        <Muted>works the queue</Muted>
      </SceneLine>
      <div className="relative mt-[6px] grid grid-cols-4 gap-[6px]">
        {COLUMNS.map((name) => (
          <div key={name} className="flex flex-col gap-[2px]">
            <div className="px-[4px] text-[11px] text-muted-foreground">
              {name}
            </div>
            <div className="h-[130px] rounded-lg bg-background" />
          </div>
        ))}
        <div
          data-slot="tour-board-card"
          data-column={column}
          className="absolute top-[24px] left-0 w-[calc((100%-18px)/4)] rounded-lg border border-border bg-card px-[8px] py-[6px] text-[11.5px] transition-transform duration-panel ease-standard motion-reduce:transition-none"
          style={{ transform: `translateX(calc(${column} * (100% + 6px)))` }}>
          <b className="font-semibold">BIL-12</b>
          <div>Fix rounding</div>
          <Cue at={0} className="text-[10.5px] text-muted-foreground">
            own branch · worktree
          </Cue>
          <Cue at={1} className="text-[10.5px] text-muted-foreground">
            PR #81
          </Cue>
          <Cue at={2} className="text-[10.5px] text-success">
            merged ✓
          </Cue>
        </div>
      </div>
    </SceneFrame>
  );
}
