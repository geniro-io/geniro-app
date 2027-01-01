import logoUrl from '../assets/logo.png';
import { cn } from './ui/utils';

const SIZES = {
  topbar: 'h-[26px]',
  bar: 'h-[34px]',
  rail: 'w-[62px]',
  hero: 'h-16',
} as const;

/**
 * The Geniro wordmark. The single place the logo asset is imported and the alt
 * text is written — every surface renders it through here at a named size.
 */
export function Logo({
  size = 'topbar',
  className,
}: {
  size?: keyof typeof SIZES;
  className?: string;
}): React.JSX.Element {
  return (
    <img
      src={logoUrl}
      alt="Geniro"
      className={cn('w-auto select-none', SIZES[size], className)}
    />
  );
}
