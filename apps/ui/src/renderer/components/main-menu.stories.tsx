import type { Meta, StoryObj } from '@storybook/react-vite';
import { useLayoutEffect, useRef, useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { MainMenu, type MainMenuProps } from './main-menu';
import type { AppView } from './nav-rail';

function Demo({
  wide: startWide,
  view: startView,
  tapped,
  ...props
}: MainMenuProps & {
  wide: boolean;
  /** The tile a finger taps first, which brings the menu up over the page. */
  tapped?: AppView;
}): React.JSX.Element {
  const [view, setView] = useState(startView);
  const [wide, setWide] = useState(startWide);
  const host = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const tile =
      tapped === undefined
        ? null
        : host.current?.querySelector(`[data-nav="${tapped}"]`);
    // Without bubbling, so the menu beside this one does not take it for a press outside.
    tile?.dispatchEvent(
      new PointerEvent('pointerdown', { pointerType: 'touch' }),
    );
    tile?.dispatchEvent(new MouseEvent('click', { cancelable: true }));
  }, [tapped]);
  return (
    <div
      ref={host}
      className="flex h-[560px] w-[520px] overflow-hidden rounded-card border border-border bg-window">
      <MainMenu
        {...props}
        wide={wide}
        view={view}
        onNavigate={setView}
        onToggle={() => setWide(!wide)}
      />
      <div className="flex-1 bg-background p-[20px] text-[13px] text-muted-foreground">
        The page keeps its place while the menu stands over it.
      </div>
    </div>
  );
}

const meta = {
  title: 'Components/MainMenu',
  component: MainMenu,
  args: {
    wide: false,
    view: 'scheduled',
    onNavigate: () => undefined,
    onToggle: () => undefined,
    counts: { chats: 128, scheduled: 2, knowledge: 4, settings: 1 },
    footToggle: true,
  },
  render: (args) => <Demo {...args} />,
} satisfies Meta<typeof MainMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Folded: rest the mouse on the rail, press → on a tile, or tap one. */
export const Folded: Story = {};

/** Folded, over the page and kept open beside it, in both themes. A press beside the menu closes the one over the page. */
export const Sheet: Story = {
  render: (args) => (
    <ThemePair className="flex flex-col gap-[24px]">
      <Demo {...args} />
      <Demo {...args} tapped="tasks" />
      <Demo {...args} wide />
    </ThemePair>
  ),
};

export const KeptOpen: Story = { args: { wide: true } };
