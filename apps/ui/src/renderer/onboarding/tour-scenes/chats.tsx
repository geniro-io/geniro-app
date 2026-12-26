import { CircleCheck } from 'lucide-react';

import { primaryKeys } from '../../../shared/shortcuts';
import { Spinner } from '../../components/ui/spinner';
import { cn } from '../../components/ui/utils';
import { useTouchDevice } from '../../components/use-touch-device';
import {
  Cue,
  Muted,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePill,
  ScenePress,
  SceneTick,
  useCueReached,
  UserBubble,
  useSceneAgents,
} from './scene-parts';

export const CHATS_CUES: readonly number[] = [
  0, 500, 1100, 1700, 2300, 2900, 3300, 3800, 4600, 5800,
];

export function ChatsScene(): React.JSX.Element {
  const [agent] = useSceneAgents();
  const done = useCueReached(7);
  return (
    <SceneFrame>
      <SceneLine className="my-px justify-between">
        <b className="font-semibold">Add dark mode</b>
        <ScenePill>{agent.name}</ScenePill>
      </SceneLine>
      <Cue at={0}>
        <UserBubble>Add a dark mode toggle to Settings</UserBubble>
      </Cue>
      <Cue at={1}>
        <SceneLine className="my-px">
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
        <SceneLine className="my-px">
          <ScenePill>
            3 files · <span className="text-success">+42</span>
            <span className="text-destructive">−8</span>
          </ScenePill>
          <ScenePill>Review changes</ScenePill>
        </SceneLine>
      </Cue>
      <Cue at={7}>
        <SceneLine className="my-px">
          <span
            aria-hidden="true"
            className="size-[7px] shrink-0 rounded-full bg-success"
          />
          <span>Done. The toggle works; tests pass.</span>
        </SceneLine>
      </Cue>
      <Cue at={8}>
        <SuggestedReplyField />
      </Cue>
    </SceneFrame>
  );
}

/** The message field with a suggested reply, taken at the last cue. */
function SuggestedReplyField(): React.JSX.Element {
  const taken = useCueReached(9);
  const touch = useTouchDevice();
  return (
    <SceneLine className="my-0 h-[26px] justify-between rounded-lg border border-border bg-background pr-[3px] pl-[9px]">
      <span
        data-slot="tour-suggestion"
        data-taken={taken}
        className={cn(
          'truncate',
          taken ? 'text-foreground' : 'text-muted-foreground',
        )}>
        Add a test for the toggle
      </span>
      <ScenePress at={9}>
        {touch ? 'Use' : primaryKeys('accept-suggestion')}
      </ScenePress>
    </SceneLine>
  );
}
