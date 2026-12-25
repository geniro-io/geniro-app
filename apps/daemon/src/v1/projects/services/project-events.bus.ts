import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

import type { ProjectsChangedEvent } from '../projects.types';

/**
 * In-process pub-sub for project writes — the `MemoryEventBus` shape. Every
 * write through `ProjectsService` publishes after it is flushed, and the
 * notifications gateway broadcasts each event as `projects_changed`.
 */
@Injectable()
export class ProjectEventBus {
  private readonly changes = new Subject<ProjectsChangedEvent>();
  private readonly switches = new Subject<string>();

  publish(event: ProjectsChangedEvent): void {
    this.changes.next(event);
  }

  /** A project's autopilot was switched on or off; told inside the daemon only. */
  publishAutopilotSwitch(projectId: string): void {
    this.switches.next(projectId);
  }

  autopilotSwitches(): Observable<string> {
    return this.switches.asObservable();
  }

  allChanges(): Observable<ProjectsChangedEvent> {
    return this.changes.asObservable();
  }
}
