/** The look every row of the chat list shares: 52px on a Mac, 66px on a phone. */
export const CHAT_ROW_CLASS =
  'group mx-[6px] gap-[2px] rounded-lg px-[10px] py-[7px] select-none [-webkit-touch-callout:none] hover:bg-card max-sm:py-[11px]';

/** The header of a section of the list: its name stands over the rows' titles, its fold at their right edge. */
export const LIST_SECTION_CLASS =
  'mt-[8px] flex h-[28px] w-full items-center gap-[8px] pr-[12px] pl-[16px] text-left text-[12.5px] font-semibold text-muted-foreground max-sm:mb-[2px] max-sm:h-touch max-sm:pr-[10px] max-sm:text-[15px]';

export const CHAT_ROW_LINE_CLASS = 'relative min-h-[20px] max-sm:min-h-[22px]';

export const CHAT_ROW_GLYPH_CLASS =
  'relative flex w-[14px] shrink-0 items-center justify-center max-sm:w-[18px] max-sm:[&_svg]:size-[16px] max-sm:[&_[data-slot=spinner]]:size-[16px]';

export const CHAT_ROW_TITLE_CLASS =
  'text-[13px]/[18px] font-medium text-foreground max-sm:text-[17px]/[22px]';

export const CHAT_ROW_TIME_CLASS =
  'shrink-0 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums max-sm:text-[13px]';

export const CHAT_ROW_SUB_CLASS =
  'min-h-[16px] pl-[22px] text-[12px]/[16px] text-muted-foreground max-sm:min-h-[20px] max-sm:pl-[26px] max-sm:text-[15px]/[20px]';
