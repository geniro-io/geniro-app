import { cva } from 'class-variance-authority';

import { cn } from './ui/utils';

const countBadgeVariants = cva(
  'inline-flex items-center justify-center rounded-lg bg-attention px-[4px] text-[10px] font-bold leading-none tabular-nums text-attention-foreground',
  {
    variants: {
      size: {
        default: 'h-[16px] min-w-[16px]',
        rail: 'h-[15px] min-w-[15px]',
      },
    },
    defaultVariants: { size: 'default' },
  },
);

/** How many things wait on the user. Past 99 it reads "99+". */
export function CountBadge({
  count,
  size,
  className,
}: {
  count: number;
  size?: 'default' | 'rail';
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="count-badge"
      className={cn(countBadgeVariants({ size }), className)}>
      {count > 99 ? '99+' : count}
    </span>
  );
}
