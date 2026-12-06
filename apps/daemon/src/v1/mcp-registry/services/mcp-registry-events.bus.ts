import { Injectable } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

import type { McpRegistryChangedEvent } from '../mcp-registry.types';

/** In-process pub-sub for registry writes; the gateway broadcasts each as `mcp_registry_changed`. */
@Injectable()
export class McpRegistryEventBus {
  private readonly changes = new Subject<McpRegistryChangedEvent>();

  publish(event: McpRegistryChangedEvent): void {
    this.changes.next(event);
  }

  allChanges(): Observable<McpRegistryChangedEvent> {
    return this.changes.asObservable();
  }
}
