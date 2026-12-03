import { CircleCheck } from 'lucide-react';

import { Spinner } from '../../components/ui/spinner';
import {
  Cue,
  Muted,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePill,
  SceneTick,
  useCueReached,
  UserBubble,
  useSceneAgents,
} from './scene-parts';

export const CHATS_CUES: readonly number[] = [
  0, 500, 1100, 1700, 2300, 2900, 3300, 3800,
];

export function ChatsScene(): React.JSX.Element {
  const [agent] = useSceneAgents();
  const done = useCueReached(7);
  return (
    <SceneFrame>
      <SceneLine className="justify-between">
        <b className="font-semibold">Add dark mode</b>
        <ScenePill>{agent.shortName}</ScenePill>
      </SceneLine>
      <Cue at={0}>
        <UserBubble>Add a dark mode toggle to Settings</UserBubble>
      </Cue>
      <Cue at={1}>
        <SceneLine>
          {done ? (
            <CircleCheck
              aria-hidden="true"
              className="size-[13px] text-success"
            />
          ) : (
            <Spinner className="size-[12px] text-info" />
          )}
          <Muted>Thinking · reading the settings page</Muted>
        </SceneLine>
      </Cue>
      <Cue at={2}>
        <SceneBox>
          <SceneTick at={3}>Find the settings page</SceneTick>
          <SceneTick at={4}>Add the toggle and its style</SceneTick>
          <SceneTick at={5}>Run the tests</SceneTick>
        </SceneBox>
      </Cue>
      <Cue at={6}>
        <SceneLine>
          <ScenePill>
            3 files · <span className="text-success">+42</span>
            <span className="text-destructive">−8</span>
          </ScenePill>
          <ScenePill>Review changes</ScenePill>
        </SceneLine>
      </Cue>
      <Cue at={7}>
        <SceneLine>
          <span
            aria-hidden="true"
            className="size-[7px] shrink-0 rounded-full bg-success"
          />
          <span>
            Done. The toggle is in Settings → General; the tests pass.
          </span>
        </SceneLine>
      </Cue>
    </SceneFrame>
  );
}
