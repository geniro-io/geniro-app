import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

import type { SchedulesChangedEvent } from '../schedules.types';

/**
 * In-process pub-sub for schedule writes and fires; the notifications gateway
 * broadcasts each event as `schedules_changed`.
 */
@Injectable()
export class ScheduleEventBus {
  private readonly changes = new Subject<SchedulesChangedEvent>();

  publish(event: SchedulesChangedEvent): void {
    this.changes.next(event);
  }

  allChanges(): Observable<SchedulesChangedEvent> {
    return this.changes.asObservable();
  }
}
