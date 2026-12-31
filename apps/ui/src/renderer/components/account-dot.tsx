import type { ProfileColor } from '../../shared/contracts';
import { PaletteDot } from './ui/palette-dot';

/** The mark of an agent app's account: the colour it was given, or a neutral dot. Its name always stands beside it. */
export function AccountDot({
  color,
}: {
  color: ProfileColor | undefined;
}): React.JSX.Element {
  return color === undefined ? (
    <span
      aria-hidden="true"
      className="size-[8px] shrink-0 rounded-full bg-hint"
    />
  ) : (
    <PaletteDot color={color} className="size-[8px]" />
  );
}
