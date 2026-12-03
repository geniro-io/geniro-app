import { CircleCheck } from 'lucide-react';

import { AttentionBar } from '../../components/attention-bar';
import { Spinner } from '../../components/ui/spinner';
import {
  Cue,
  Muted,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePill,
  ScenePress,
  useCueReached,
  useSceneAgents,
} from './scene-parts';

export const COMMAND_CUES: readonly number[] = [1200, 2000, 2800, 3000, 3400];

export function CommandScene(): React.JSX.Element {
  const [manager] = useSceneAgents();
  const asked = useCueReached(0);
  const answered = useCueReached(2);
  const asking = asked && !answered;
  const notesDone = useCueReached(4);
  return (
    <SceneFrame>
      <SceneBox className="text-center">
        <b className="font-semibold">Manager</b>{' '}
        <Muted>· {manager.shortName} · runs 4 threads</Muted>
      </SceneBox>
      <div className="mt-[8px] grid grid-cols-2 gap-[6px]">
        <SceneBox>
          <div className="text-[11px] text-muted-foreground">Billing · 2</div>
          <SceneLine className="my-[3px]">
            <Spinner className="size-[12px] text-info" />
            <span className="truncate">Fix rounding</span>
          </SceneLine>
          <SceneLine className="relative my-[3px]">
            {asking ? <AttentionBar inset="row" /> : null}
            <Spinner className="size-[12px] text-info" />
            <span className="truncate">Export CSV</span>
            <Cue at={0} className="ml-auto">
              {asking ? (
                <ScenePill className="bg-attention-soft">Needs you</ScenePill>
              ) : null}
            </Cue>
          </SceneLine>
        </SceneBox>
        <SceneBox>
          <div className="text-[11px] text-muted-foreground">Docs · 2</div>
          <SceneLine className="my-[3px]">
            <Spinner className="size-[12px] text-info" />
            <span className="truncate">Update README</span>
          </SceneLine>
          <SceneLine className="my-[3px]">
            {notesDone ? (
              <CircleCheck
                aria-hidden="true"
                className="size-[13px] text-success"
              />
            ) : (
              <Spinner className="size-[12px] text-info" />
            )}
            <span className="truncate">Release notes</span>
          </SceneLine>
        </SceneBox>
      </div>
      <Cue at={1} className="mt-[8px]">
        <SceneBox>
          <SceneLine className="my-0">
            <b className="font-semibold">Export CSV asks:</b>
            <span className="truncate">Include archived rows?</span>
            <span className="ml-auto">
              <ScenePress at={2}>Answer: no</ScenePress>
            </span>
          </SceneLine>
        </SceneBox>
      </Cue>
      <Cue at={3}>
        <SceneLine>
          <Muted>Manager: “Asked billing to rebase on main.”</Muted>
        </SceneLine>
      </Cue>
    </SceneFrame>
  );
}
