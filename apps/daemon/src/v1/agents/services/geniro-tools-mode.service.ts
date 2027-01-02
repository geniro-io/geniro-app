import { Injectable } from '@nestjs/common';

import {
  type CodeModeBridges,
  DEFAULT_CODE_MODE_BRIDGES,
  DEFAULT_GENIRO_TOOLS_MODE,
  type GeniroToolsMode,
  NO_CODE_MODE_BRIDGES,
} from '../chat.types';

export interface PickedTools {
  mode: GeniroToolsMode;
  bridges: CodeModeBridges;
}

/**
 * The user's pick between code mode and the classic named tools, and which
 * namespaces beside `geniro` a script gets, as Electron main pushed them
 * (`PUT /v1/agents/geniro-tools`). In memory only, like `AgentOptionsService`:
 * every daemon start is told again. A chat another Geniro started here goes by
 * the pick of that one.
 */
@Injectable()
export class GeniroToolsModeService {
  private pushed: PickedTools | null = null;
  private homeOf: (runId: string) => PickedTools | null = () => null;
  private readonly listeners = new Set<() => void>();

  set(
    mode: GeniroToolsMode,
    bridges: CodeModeBridges = DEFAULT_CODE_MODE_BRIDGES,
  ): void {
    this.pushed = { mode, bridges: { ...bridges } };
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** What was pushed, null before that. */
  get picked(): PickedTools | null {
    return this.pushed;
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Where the picks of the Macs whose chats run here are read: none for a chat of this Geniro. */
  useHomes(homeOf: (runId: string) => PickedTools | null): void {
    this.homeOf = homeOf;
  }

  get mode(): GeniroToolsMode {
    return this.modeOf();
  }

  get bridges(): CodeModeBridges {
    return this.bridgesOf();
  }

  modeOf(runId?: string): GeniroToolsMode {
    return this.pickOf(runId)?.mode ?? DEFAULT_GENIRO_TOOLS_MODE;
  }

  /** The bridges a script of the run gets — none outside code mode. */
  bridgesOf(runId?: string): CodeModeBridges {
    return this.modeOf(runId) === 'code'
      ? (this.pickOf(runId)?.bridges ?? DEFAULT_CODE_MODE_BRIDGES)
      : NO_CODE_MODE_BRIDGES;
  }

  private pickOf(runId: string | undefined): PickedTools | null {
    return (runId === undefined ? null : this.homeOf(runId)) ?? this.pushed;
  }
}
