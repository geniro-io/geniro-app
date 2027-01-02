import { CopyButton } from './copy-button';

/** A command for a terminal of the user's own, with a button that copies it whole. */
export function CopyCommand({
  command,
}: {
  command: string;
}): React.JSX.Element {
  return (
    <span className="flex max-w-full min-w-0 items-center gap-[6px] rounded-md bg-accent py-[4px] pr-[4px] pl-[10px]">
      <code
        title={command}
        className="type-mono min-w-0 flex-1 truncate text-foreground">
        {command}
      </code>
      <CopyButton text={command} label="Copy the command" />
    </span>
  );
}
