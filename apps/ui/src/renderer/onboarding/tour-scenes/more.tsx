import { AppWindow, Globe, type LucideIcon, Smartphone } from 'lucide-react';
import { createElement } from 'react';

import { navItem } from '../../components/nav-rail';
import { SceneBox, SceneFrame, SceneLine } from './scene-parts';

const MORE: readonly { icon: LucideIcon; title: string; line: string }[] = [
  {
    icon: Globe,
    title: 'Browser',
    line: 'Your preview stand beside the chat.',
  },
  {
    icon: AppWindow,
    title: 'Pages and cards',
    line: 'Reports, charts, plans you can click.',
  },
  {
    icon: navItem('stats').icon,
    title: navItem('stats').label,
    line: 'Spend, tokens, CPU and RAM per thread.',
  },
  {
    icon: Smartphone,
    title: 'Your phone',
    line: 'Follow and steer chats on Wi-Fi.',
  },
];

/** "And more": a still card, nothing plays. */
export function MoreScene(): React.JSX.Element {
  return (
    <SceneFrame className="grid grid-cols-2 grid-rows-2 gap-[8px]">
      {MORE.map(({ icon, title, line }) => (
        <SceneBox key={title}>
          <SceneLine className="my-0">
            {createElement(icon, {
              'aria-hidden': true,
              className: 'size-[14px] text-muted-foreground',
            })}
            <b className="font-semibold">{title}</b>
          </SceneLine>
          <div className="text-muted-foreground">{line}</div>
        </SceneBox>
      ))}
    </SceneFrame>
  );
}
