import { Check } from 'lucide-react';

import {
  Cue,
  Muted,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePress,
  SceneTick,
} from './scene-parts';

export const IMPROVE_CUES: readonly number[] = [
  0, 1200, 2200, 2800, 3100, 3600,
];

export function ImproveScene(): React.JSX.Element {
  return (
    <SceneFrame className="flex flex-col gap-[6px]">
      <Cue at={0}>
        <SceneBox>
          <b className="font-semibold">Archive “Fix flaky login test”?</b>
          <SceneLine className="my-[3px]">
            <Check aria-hidden="true" className="size-[13px] text-success" />
            <span>Extract lessons from this thread</span>
            <Muted>· usually $0.04</Muted>
          </SceneLine>
        </SceneBox>
      </Cue>
      <Cue at={1}>
        <SceneBox>
          <b className="font-semibold">2 lessons saved to memory</b>
          <div className="text-muted-foreground">
            Run the e2e suite twice before saying it is done.
          </div>
        </SceneBox>
      </Cue>
      <Cue at={2}>
        <SceneBox>
          <SceneLine className="my-0">
            <b className="shrink-0 font-semibold">Team analysis · 12 runs</b>
            <Muted>Reviewer re-reads unchanged files — 18% of the cost</Muted>
          </SceneLine>
          <SceneTick at={3}>Tell Reviewer to read only the diff</SceneTick>
          <SceneTick at={4}>
            Builder: run tests before calling Reviewer
          </SceneTick>
          <SceneLine className="my-0 justify-end">
            <ScenePress at={5}>Apply selected</ScenePress>
          </SceneLine>
        </SceneBox>
      </Cue>
    </SceneFrame>
  );
}
