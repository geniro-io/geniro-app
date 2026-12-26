import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

/**
 * One saved agent created, saved or deleted, broadcast as
 * `saved_agents_changed`. TWIN PARSER: `parseSavedAgentsChanged` in
 * `apps/ui/src/renderer/daemon-client.ts`.
 */
export interface SavedAgentsChangedEvent {
  id: string;
}

@Injectable()
export class AgentLibraryEventBus {
  private readonly changes = new Subject<SavedAgentsChangedEvent>();

  publish(event: SavedAgentsChangedEvent): void {
    this.changes.next(event);
  }

  allChanges(): Observable<SavedAgentsChangedEvent> {
    return this.changes.asObservable();
  }
}
