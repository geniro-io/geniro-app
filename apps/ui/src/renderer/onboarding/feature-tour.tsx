import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { createElement, useContext, useState } from 'react';

import { agentDisplayName, AgentIdentityContext } from '../agent-identity';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import {
  joinNames,
  TOUR_FEATURES,
  type TourFeature,
  type TourFeatureId,
  whereLine,
} from './tour-content';
import { AGENTS_CUES, AgentsScene } from './tour-scenes/agents';
import { BOARD_CUES, BoardScene } from './tour-scenes/board';
import { CHATS_CUES, ChatsScene } from './tour-scenes/chats';
import { COMMAND_CUES, CommandScene } from './tour-scenes/command';
import { DYNAMIC_CUES, DynamicScene } from './tour-scenes/dynamic';
import { IMPROVE_CUES, ImproveScene } from './tour-scenes/improve';
import { MEMORY_CUES, MemoryScene } from './tour-scenes/memory';
import { MoreScene } from './tour-scenes/more';
import { SceneFrameContext } from './tour-scenes/scene-parts';
import { TEAMS_CUES, TeamsScene } from './tour-scenes/teams';
import { useScenePlayback } from './use-scene-playback';

const NO_CUES: readonly number[] = [];

const SCENES: Record<
  TourFeatureId,
  { cues: readonly number[]; Scene: () => React.JSX.Element }
> = {
  chats: { cues: CHATS_CUES, Scene: ChatsScene },
  agents: { cues: AGENTS_CUES, Scene: AgentsScene },
  teams: { cues: TEAMS_CUES, Scene: TeamsScene },
  dynamic: { cues: DYNAMIC_CUES, Scene: DynamicScene },
  command: { cues: COMMAND_CUES, Scene: CommandScene },
  board: { cues: BOARD_CUES, Scene: BoardScene },
  memory: { cues: MEMORY_CUES, Scene: MemoryScene },
  improve: { cues: IMPROVE_CUES, Scene: ImproveScene },
  more: { cues: NO_CUES, Scene: MoreScene },
};

function useOneLiner(feature: TourFeature): string {
  const identities = useContext(AgentIdentityContext);
  if (!feature.oneLiner.includes('{agents}')) {
    return feature.oneLiner;
  }
  const names = identities.map((identity) =>
    agentDisplayName(identities, identity.agent),
  );
  return feature.oneLiner.replace(
    '{agents}',
    names.length > 0 ? joinNames(names) : 'Your coding agents',
  );
}

/**
 * Geniro's main features, one at a time: a list, and a stage that plays the
 * picked feature's scene once on sample data, with what it is, an example and
 * where it lives. Shared by onboarding's tour step and the Geniro guide.
 */
export function FeatureTour(): React.JSX.Element {
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<TourFeatureId>>(
    () => new Set([TOUR_FEATURES[0].id]),
  );
  const feature = TOUR_FEATURES[index] ?? TOUR_FEATURES[0];
  const next = TOUR_FEATURES[(index + 1) % TOUR_FEATURES.length];
  const { cues, Scene } = SCENES[feature.id];
  const { frame, replay } = useScenePlayback(cues);
  const oneLiner = useOneLiner(feature);

  const pick = (at: number): void => {
    setIndex(at);
    const id = TOUR_FEATURES[at]?.id;
    if (id !== undefined) {
      setSeen((prev) => new Set(prev).add(id));
    }
  };

  return (
    <div data-slot="feature-tour" className="@container">
      <div className="flex gap-[16px] @max-[560px]:flex-col @max-[560px]:gap-[12px]">
        <nav
          aria-label="Features"
          className="flex w-[176px] shrink-0 flex-col gap-[2px] @max-[560px]:w-auto @max-[560px]:flex-row @max-[560px]:overflow-x-auto @max-[560px]:pb-[2px] @max-[560px]:[scrollbar-width:none]">
          {TOUR_FEATURES.map((item, at) => {
            const current = at === index;
            const wasSeen = seen.has(item.id);
            return (
              <Button
                key={item.id}
                variant="ghost"
                data-seen={wasSeen || undefined}
                aria-current={current ? 'true' : undefined}
                className={cn(
                  'h-auto min-h-[36px] shrink-0 justify-start gap-[8px] rounded-lg px-[9px] py-[6px] text-left font-normal whitespace-normal @max-[560px]:whitespace-nowrap',
                  current && 'bg-accent',
                )}
                onClick={() => pick(at)}>
                <span
                  className={cn(
                    'flex size-[24px] shrink-0 items-center justify-center rounded-md bg-accent text-muted-foreground',
                    wasSeen && 'text-success',
                  )}>
                  {createElement(item.icon, {
                    'aria-hidden': true,
                    className: 'size-[13px]',
                  })}
                </span>
                <span className="min-w-0 text-[13px] leading-[18px]">
                  {item.title}
                </span>
                {wasSeen && !current ? (
                  <Check
                    aria-label="seen"
                    className="ml-auto size-[12px] shrink-0 text-success @max-[560px]:hidden"
                  />
                ) : null}
              </Button>
            );
          })}
        </nav>
        <section
          aria-label={feature.title}
          className="flex min-w-0 flex-1 flex-col">
          <SceneFrameContext.Provider value={frame}>
            <Scene />
          </SceneFrameContext.Provider>
          <h2 className="mt-[12px] text-[15px] leading-[20px] font-semibold">
            {feature.title}{' '}
            <span className="text-[13px] font-normal text-muted-foreground">
              · {oneLiner}
            </span>
          </h2>
          <p className="mt-[4px] text-[13px] leading-[1.45] text-muted-foreground">
            {feature.description}
          </p>
          <p className="mt-[8px] rounded-lg bg-accent px-[9px] py-[6px] text-[12.5px] leading-[1.45]">
            Example: {feature.example}
          </p>
          <div className="mt-[8px] flex min-h-[28px] items-center justify-between gap-[8px]">
            <span className="min-w-0 truncate text-[12px] text-hint">
              Where: {whereLine(feature)}
            </span>
            <span className="flex shrink-0 items-center gap-[6px]">
              {feature.animated ? (
                <Button variant="ghost" size="sm" onClick={replay}>
                  <RotateCcw className="size-3.5" />
                  Replay
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => pick((index + 1) % TOUR_FEATURES.length)}>
                Next: {next?.title}
                <ArrowRight className="size-3.5" />
              </Button>
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
