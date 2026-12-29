import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

import type { TriggersChanged } from '../triggers.types';

/** Broadcast by the notifications gateway as `triggers_changed`. */
@Injectable()
export class TriggerEventBus {
  private readonly changes = new Subject<TriggersChanged>();

  publish(): void {
    this.changes.next({});
  }

  allChanges(): Observable<TriggersChanged> {
    return this.changes.asObservable();
  }
}
