import { CircleCheck } from 'lucide-react';

import {
  Cue,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePill,
  UserBubble,
} from './scene-parts';

export const MEMORY_CUES: readonly number[] = [
  300, 1100, 2000, 2700, 3200, 3700,
];

export function MemoryScene(): React.JSX.Element {
  return (
    <SceneFrame className="grid grid-cols-2 gap-[8px]">
      <SceneBox>
        <b className="font-semibold">Chat · Tuesday</b>
        <Cue at={0}>
          <SceneLine>
            <ScenePill>Saved memory · Use pnpm, not npm</ScenePill>
          </SceneLine>
        </Cue>
        <Cue at={1}>
          <SceneLine>
            <ScenePill>Saved knowledge · Release checklist</ScenePill>
          </SceneLine>
        </Cue>
      </SceneBox>
      <SceneBox>
        <b className="font-semibold">Chat · Friday</b>
        <Cue at={2}>
          <UserBubble>Install the deps and cut a release</UserBubble>
        </Cue>
        <Cue at={3}>
          <SceneLine>
            <ScenePill>Read memory · Use pnpm</ScenePill>
          </SceneLine>
        </Cue>
        <Cue at={4}>
          <SceneLine>
            <ScenePill>Read knowledge · Release checklist</ScenePill>
          </SceneLine>
        </Cue>
        <Cue at={5}>
          <SceneLine>
            <CircleCheck
              aria-hidden="true"
              className="size-[13px] text-success"
            />
            <span>pnpm install · checklist followed</span>
          </SceneLine>
        </Cue>
      </SceneBox>
    </SceneFrame>
  );
}
