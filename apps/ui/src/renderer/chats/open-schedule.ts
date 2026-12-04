/** Opens the Scheduled page, on one schedule when given an id. */
export function openSchedule(scheduleId: string | null): void {
  window.location.hash =
    scheduleId === null
      ? '#/scheduled'
      : `#/scheduled/${encodeURIComponent(scheduleId)}`;
}
