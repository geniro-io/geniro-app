import { Injectable } from '@nestjs/common';

import { DEFAULT_GENIRO_TOOLS_MODE, type GeniroToolsMode } from '../chat.types';

/**
 * The user's pick between code mode and the classic named tools, as Electron
 * main pushed it (`PUT /v1/agents/geniro-tools`). In memory only, like
 * `AgentOptionsService`: every daemon start is told again.
 */
@Injectable()
export class GeniroToolsModeService {
  private pushed: GeniroToolsMode = DEFAULT_GENIRO_TOOLS_MODE;

  set(mode: GeniroToolsMode): void {
    this.pushed = mode;
  }

  get mode(): GeniroToolsMode {
    return this.pushed;
  }
}
