import { CircleCheck, CornerDownRight } from 'lucide-react';

import { MemberAvatar } from '../../components/member-avatar';
import { Spinner } from '../../components/ui/spinner';
import {
  Cue,
  Muted,
  SceneFrame,
  SceneLine,
  ScenePill,
  useCueReached,
} from './scene-parts';

export const TEAMS_CUES: readonly number[] = [300, 900, 1700, 2300, 3000, 3800];

function Call({ name, ask }: { name: string; ask: string }): React.JSX.Element {
  return (
    <SceneLine className="pl-[22px]">
      <CornerDownRight aria-hidden="true" className="size-[13px] text-info" />
      <MemberAvatar name={name} size={20} />
      <b className="font-medium">{name}</b>
      <Muted>call: “{ask}”</Muted>
    </SceneLine>
  );
}

function Answer({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <SceneLine className="pl-[22px]">
      <CircleCheck aria-hidden="true" className="size-[13px] text-success" />
      <Muted>{children}</Muted>
    </SceneLine>
  );
}

export function TeamsScene(): React.JSX.Element {
  const reviewed = useCueReached(5);
  return (
    <SceneFrame>
      <SceneLine>
        <ScenePill>Team · Plan, build, review</ScenePill>
        <Muted>You: ship the CSV export</Muted>
      </SceneLine>
      <Cue at={0}>
        <SceneLine>
          <MemberAvatar name="Builder" size={20} />
          <b className="font-medium">Builder</b>
          <Muted>leads · takes your message</Muted>
        </SceneLine>
      </Cue>
      <Cue at={1}>
        <Call name="Planner" ask="plan the export" />
      </Cue>
      <Cue at={2}>
        <Answer>Planner answered: 4 steps</Answer>
      </Cue>
      <Cue at={3}>
        <SceneLine>
          {reviewed ? (
            <CircleCheck
              aria-hidden="true"
              className="size-[13px] text-success"
            />
          ) : (
            <Spinner className="size-[12px] text-info" />
          )}
          <Muted>Builder works · 3 files changed</Muted>
        </SceneLine>
      </Cue>
      <Cue at={4}>
        <Call name="Reviewer" ask="review the change" />
      </Cue>
      <Cue at={5}>
        <Answer>1 finding — Builder fixed it</Answer>
      </Cue>
    </SceneFrame>
  );
}
