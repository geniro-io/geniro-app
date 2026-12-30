import { cn } from '../components/ui/utils';

export const MAC_ONLY_SECTIONS_TEXT =
  'Voice, Storage, Integrations and Sharing are set up in Geniro on your Mac. To dictate here, use your keyboard’s microphone.';

/** What a paired device shows in place of the sections only the Mac can change. */
export function MacOnlySections({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <p
      data-slot="mac-only-sections"
      className={cn(
        'text-[13px] leading-[1.45] text-muted-foreground max-sm:text-[15px]',
        className,
      )}>
      {MAC_ONLY_SECTIONS_TEXT}
    </p>
  );
}
