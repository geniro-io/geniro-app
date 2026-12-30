import { cva } from 'class-variance-authority';

import { type AvatarTone, avatarToneOf } from './member-avatar';
import { cn } from './ui/utils';

const TONE: Record<AvatarTone, string> = {
  'avatar-1': 'bg-avatar-1/20 text-avatar-1',
  'avatar-2': 'bg-avatar-2/20 text-avatar-2',
  'avatar-3': 'bg-avatar-3/20 text-avatar-3',
  'avatar-4': 'bg-avatar-4/20 text-avatar-4',
  'avatar-5': 'bg-avatar-5/20 text-avatar-5',
  'avatar-6': 'bg-avatar-6/20 text-avatar-6',
  'avatar-7': 'bg-avatar-7/20 text-avatar-7',
  'avatar-8': 'bg-avatar-8/20 text-avatar-8',
};

export const MCP_SERVER_ICON_SIZES = [16, 20, 28, 36, 40] as const;
export type McpServerIconSize = (typeof MCP_SERVER_ICON_SIZES)[number];

const iconVariants = cva(
  'flex shrink-0 items-center justify-center leading-none font-semibold tracking-[-0.01em] uppercase select-none',
  {
    variants: {
      size: {
        16: 'size-[16px] rounded-[4px] text-[9.5px]',
        20: 'size-[20px] rounded-[5px] text-[10.5px]',
        28: 'size-[28px] rounded-[7px] text-[12.5px]',
        36: 'size-[36px] rounded-[9px] text-[15px]',
        40: 'size-[40px] rounded-[10px] text-[16px]',
      },
    },
  },
);

/**
 * An MCP server's mark: the first letter of its name on a square in the
 * avatar palette, the tone picked from the name so a server keeps its colour
 * on every screen.
 */
export function McpServerIcon({
  name,
  size = 28,
  className,
}: {
  name: string;
  size?: McpServerIconSize;
  className?: string;
}): React.JSX.Element {
  const letter = [...name.trim()][0] ?? '?';
  return (
    <span
      aria-hidden="true"
      data-slot="mcp-server-icon"
      className={cn(
        iconVariants({ size }),
        TONE[avatarToneOf(name)],
        className,
      )}>
      {letter}
    </span>
  );
}
