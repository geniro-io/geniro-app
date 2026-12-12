import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

import type { TeamsChangedEvent } from '../teams.types';

/**
 * In-process pub-sub for team library writes — the `ProjectEventBus` shape.
 * `TeamStoreService` publishes after each file lands or goes, and the
 * notifications gateway broadcasts each event as `teams_changed`.
 */
@Injectable()
export class TeamLibraryEventBus {
  private readonly changes = new Subject<TeamsChangedEvent>();

  publish(event: TeamsChangedEvent): void {
    this.changes.next(event);
  }

  allChanges(): Observable<TeamsChangedEvent> {
    return this.changes.asObservable();
  }
}
