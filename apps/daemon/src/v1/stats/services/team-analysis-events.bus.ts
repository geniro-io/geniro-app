import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

/**
 * An analysis of some team started or ended, or what its card suggests was
 * filed, applied or kept. Published after the write. The notifications gateway
 * broadcasts it as `team_analyses_changed`, so an open team re-reads what waits:
 * none of these needs a recorded turn.
 */
@Injectable()
export class TeamAnalysisEventBus {
  private readonly changes = new Subject<void>();

  publishChanged(): void {
    this.changes.next();
  }

  allChanges(): Observable<void> {
    return this.changes.asObservable();
  }
}
