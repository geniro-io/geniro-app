import { Card } from './ui/card';
import { Row } from './ui/row';
import { cn } from './ui/utils';

/**
 * A block of figures on a page: a card with a title row (its title, a muted
 * hint, and the block's own controls at the right) over its content.
 */
export function FigureBlock({
  title,
  titleControl,
  help,
  hint,
  control,
  children,
  className,
}: {
  title: string;
  /** A switch drawn where the title stands; the title is then for a screen reader alone. */
  titleControl?: React.ReactNode;
  /** A "?" after the title. */
  help?: React.ReactNode;
  hint?: string;
  control?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <Card
      data-slot="figure-block"
      className={cn(
        'block min-w-0 px-[16px] pt-[14px] pb-[12px] max-sm:px-[12px] max-sm:pt-[12px] max-sm:pb-[10px]',
        className,
      )}>
      <Row gap={2} className="mb-[12px]">
        <h3
          className={cn(
            titleControl === undefined
              ? 'type-group-title shrink-0 whitespace-nowrap max-sm:text-[15px]'
              : 'sr-only',
          )}>
          {title}
        </h3>
        {titleControl}
        {help}
        {hint === undefined ? null : (
          <span
            data-slot="figure-block-hint"
            className="type-meta min-w-0 truncate text-hint max-sm:text-[13px]">
            {hint}
          </span>
        )}
        {control === undefined ? null : (
          <div className="ml-auto flex shrink-0 items-center gap-[8px]">
            {control}
          </div>
        )}
      </Row>
      {children}
    </Card>
  );
}

/** Keeps a title row at the height a control gives it, while the block has none yet. */
export function ControlRoom(): React.JSX.Element {
  return <span aria-hidden="true" className="h-[28px]" />;
}
