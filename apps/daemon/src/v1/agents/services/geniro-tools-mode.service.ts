import { Injectable } from '@nestjs/common';

import {
  type CodeModeBridges,
  DEFAULT_CODE_MODE_BRIDGES,
  DEFAULT_GENIRO_TOOLS_MODE,
  type GeniroToolsMode,
  NO_CODE_MODE_BRIDGES,
} from '../chat.types';

/**
 * The user's pick between code mode and the classic named tools, and which
 * namespaces beside `geniro` a script gets, as Electron main pushed them
 * (`PUT /v1/agents/geniro-tools`). In memory only, like `AgentOptionsService`:
 * every daemon start is told again.
 */
@Injectable()
export class GeniroToolsModeService {
  private pushed: GeniroToolsMode = DEFAULT_GENIRO_TOOLS_MODE;
  private pushedBridges: CodeModeBridges = DEFAULT_CODE_MODE_BRIDGES;

  set(
    mode: GeniroToolsMode,
    bridges: CodeModeBridges = DEFAULT_CODE_MODE_BRIDGES,
  ): void {
    this.pushed = mode;
    this.pushedBridges = { ...bridges };
  }

  get mode(): GeniroToolsMode {
    return this.pushed;
  }

  /** The bridges a script gets — none outside code mode. */
  get bridges(): CodeModeBridges {
    return this.pushed === 'code' ? this.pushedBridges : NO_CODE_MODE_BRIDGES;
  }
}
