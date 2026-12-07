import { describe, expect, it } from 'vitest';

import type { McpGatewayService } from '../../../mcp-registry/services/mcp-gateway.service';
import { McpCapability } from './mcp.capability';

function capability(copiesOff: ReadonlyMap<string, string[]>): McpCapability {
  return new McpCapability({
    offeredNames: () => ['linear', 'notion'],
    copiesOff: () => copiesOff,
  } as unknown as McpGatewayService);
}

const CALLER = { runId: 'run-1', memberId: 'member-1' };

describe("execute's paragraph on mcp", () => {
  it('says a server stands in for the CLI copy switched off on purpose, naming only that server', () => {
    const text = capability(new Map([['linear', ['linear-cli']]])).instructions(
      CALLER,
    );

    expect(text).toContain(
      "The CLI's own copy of `linear` is switched off on purpose in this chat: use these servers through `mcp`, as the user set up, not as a way around the switch-off.",
    );
    expect(text).not.toContain('of `notion`');
  });

  it('says nothing of a switch-off when no CLI copy is off', () => {
    expect(capability(new Map()).instructions(CALLER)).not.toContain(
      'switched off',
    );
  });
});
