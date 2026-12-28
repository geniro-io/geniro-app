let twelveHour = false;

/** The Mac's own clock, 12 or 24 hours, as its status says it: a paired phone shows the Mac's times in the Mac's format. */
export function setTwelveHourClock(next: boolean): void {
  twelveHour = next;
}

const pad = (n: number): string => String(n).padStart(2, '0');

function clockWords(hour: number, minute: string): string {
  return twelveHour
    ? `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`
    : `${pad(hour)}:${minute}`;
}

/** An instant's local time of day: "9:00 AM" or "09:00". */
export function clockOf(date: Date): string {
  return clockWords(date.getHours(), pad(date.getMinutes()));
}

/** A stored "HH:MM" as the clock reads it; text of another shape stays as it is. */
export function clockWord(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  return match === null ? time : clockWords(Number(match[1]), match[2]!);
}

/** An hour alone, for a column of hours: "9 AM" or "09". */
export function clockHour(hour: number): string {
  return twelveHour
    ? `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`
    : pad(hour);
}
