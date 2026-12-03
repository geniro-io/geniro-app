/**
 * The look of a count that asks for the user: the soft attention fill, ink
 * text, an icon in the attention colour, medium weight at 12.5px, and one
 * hover, press and focus. The title bar's waiting pill and the command
 * center's Inbox button both wear it.
 */
export const ATTENTION_CHIP_HOVER_CLASS =
  'is-hover:bg-[color-mix(in_srgb,var(--attention-soft),var(--foreground)_6%)]';
export const ATTENTION_CHIP_CLASS = [
  'bg-attention-soft font-medium text-[12.5px] text-foreground whitespace-nowrap',
  'transition-colors duration-fast ease-standard focus-outline is-active:opacity-72',
  ATTENTION_CHIP_HOVER_CLASS,
].join(' ');
export const ATTENTION_CHIP_ICON_CLASS = 'text-attention';
