import { CircleCheck } from 'lucide-react';

import { AgentGlyph } from '../../components/agent-glyph';
import { StatusDot } from '../../components/status-dot';
import { Spinner } from '../../components/ui/spinner';
import {
  Cue,
  Muted,
  SceneBox,
  SceneFrame,
  SceneLine,
  ScenePill,
  useCueReached,
  useSceneAgents,
} from './scene-parts';

export const AGENTS_CUES: readonly number[] = [0, 700, 1500, 2300, 3200];

export function AgentsScene(): React.JSX.Element {
  const [first, second, third] = useSceneAgents();
  const ready = useCueReached(2);
  return (
    <SceneFrame>
      <SceneBox className="divide-y divide-border py-0">
        {[
          { agent: first, status: <StatusDot tone="ok" word="Ready" /> },
          {
            agent: second,
            status: ready ? (
              <StatusDot tone="ok" word="Ready" />
            ) : (
              <StatusDot tone="warn" word="Not signed in" />
            ),
          },
          {
            agent: third,
            status: ready ? (
              <StatusDot tone="ok" word="Ready" />
            ) : (
              <StatusDot tone="bad" word="Not installed" />
            ),
          },
        ].map(({ agent, status }) => (
          <SceneLine key={agent.name} className="my-0 min-h-[30px]">
            <AgentGlyph
              icon={agent.icon}
              className="size-[14px] text-muted-foreground"
            />
            <b className="flex-1 truncate font-medium">{agent.name}</b>
            {status}
          </SceneLine>
        ))}
      </SceneBox>
      <Cue at={1}>
        <SceneLine>
          <ScenePill>Install {third.shortName}</ScenePill>
          {ready ? (
            <CircleCheck
              aria-hidden="true"
              className="size-[13px] text-success"
            />
          ) : (
            <Spinner className="size-[12px] text-info" />
          )}
          <Muted>{ready ? 'Installed' : 'Installing…'}</Muted>
        </SceneLine>
      </Cue>
      <Cue at={2}>
        <SceneLine>
          <ScenePill>Sign in to {second.shortName}</ScenePill>
          <CircleCheck
            aria-hidden="true"
            className="size-[13px] text-success"
          />
          <span className="text-success">Ready</span>
        </SceneLine>
      </Cue>
      <Cue at={3}>
        <SceneBox>
          <SceneLine className="my-0 flex-wrap">
            <b className="font-semibold">Reviewer</b>
            <Muted>· agent pool:</Muted>
            <ScenePill>1 {first.shortName} · work</ScenePill>
            <ScenePill>2 {first.shortName} · personal</ScenePill>
            <ScenePill>3 {third.shortName}</ScenePill>
          </SceneLine>
        </SceneBox>
      </Cue>
      <Cue at={4}>
        <SceneLine>
          <span
            aria-hidden="true"
            className="size-[7px] shrink-0 rounded-full bg-attention"
          />
          <span>
            Slot 1 hit its usage limit — slot 2 takes over, the work goes on.
          </span>
        </SceneLine>
      </Cue>
    </SceneFrame>
  );
}
