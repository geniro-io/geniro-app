import { describe, expect, it } from 'vitest';

import { gatewaySameServerPrompt } from './mcp-gateway';

describe('gatewaySameServerPrompt', () => {
  it('says nothing when no CLI copy repeats a Geniro server', () => {
    expect(gatewaySameServerPrompt([], false)).toBeNull();
  });

  it('names the CLI copy and the geniro_ server to use instead of asking for a sign-in', () => {
    expect(
      gatewaySameServerPrompt(
        [{ server: 'linear', copies: ['linear'] }],
        false,
      ),
    ).toBe(
      "Your own MCP server `linear` and Geniro's `geniro_linear` are the same server. Use `geniro_linear`: Geniro keeps it working. If your own copy asks for a sign-in or fails, use `geniro_linear` instead of asking the user to sign in.",
    );
  });

  it('points a code-mode turn at execute, one line per server', () => {
    const prompt = gatewaySameServerPrompt(
      [
        { server: 'linear', copies: ['linear', 'Linear'] },
        { server: 'sentry', copies: ['Sentry'] },
      ],
      true,
    );
    expect(prompt?.split('\n')).toHaveLength(2);
    expect(prompt).toContain(
      "Your own MCP server `linear` and `Linear` and Geniro's `linear` (through `execute`: `mcp.describe('linear')`, `mcp.call('linear', tool, input)`) are the same server.",
    );
    expect(prompt).not.toContain('geniro_');
  });
});
