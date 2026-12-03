import { MemberAvatar } from '../../components/member-avatar';
import { Spinner } from '../../components/ui/spinner';
import {
  Cue,
  Muted,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePill,
  ScenePress,
  UserBubble,
  useSceneAgents,
} from './scene-parts';

export const DYNAMIC_CUES: readonly number[] = [0, 700, 1900, 2600, 3200];

export function DynamicScene(): React.JSX.Element {
  const [first, second, third] = useSceneAgents();
  const members = [
    { name: 'Backend', agent: third.shortName, job: 'fix the rounding' },
    { name: 'Frontend', agent: second.shortName, job: 'show the new total' },
    { name: 'Reviewer', agent: first.shortName, job: 'review both' },
  ];
  return (
    <SceneFrame>
      <SceneLine className="justify-between">
        <b className="font-semibold">Billing fix</b>
        <Cue at={3}>
          <ScenePill>team · 4 agents</ScenePill>
        </Cue>
      </SceneLine>
      <Cue at={0}>
        <UserBubble>Have a team ship the billing fix</UserBubble>
      </Cue>
      <Cue at={1}>
        <SceneBox>
          <SceneLine className="my-0">
            <b className="font-semibold">Team plan</b>
            <Muted>· this chat leads</Muted>
          </SceneLine>
          {members.map((member) => (
            <SceneLine key={member.name} className="my-[3px]">
              <MemberAvatar name={member.name} size={20} />
              <span>{member.name}</span>
              <Muted>
                · {member.agent} · {member.job}
              </Muted>
            </SceneLine>
          ))}
          <SceneLine className="my-0 justify-end">
            <ScenePress at={2}>Start</ScenePress>
          </SceneLine>
        </SceneBox>
      </Cue>
      <Cue at={4}>
        <SceneLine>
          <Spinner className="size-[12px] text-info" />
          <Muted>Backend is working · your conversation stays</Muted>
        </SceneLine>
      </Cue>
    </SceneFrame>
  );
}
