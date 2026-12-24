import { describe, expect, it } from 'vitest';

import { validateListAgentThreadsArgs } from './list-agent-threads.reader';

describe('validateListAgentThreadsArgs', () => {
  it('accepts no arguments', () => {
    expect(validateListAgentThreadsArgs({})).toBeNull();
  });

  it('refuses an argument it does not read rather than ignoring it', () => {
    expect(validateListAgentThreadsArgs({ thread: 'call-1' })).toMatchObject({
      status: 'error',
      error: expect.stringContaining("unknown argument(s) 'thread'"),
    });
  });
});

describe('validateListAgentThreadsArgs, an agent to narrow by', () => {
  it('accepts agent', () => {
    expect(validateListAgentThreadsArgs({ agent: 'qa' })).toBeNull();
  });

  it('still refuses anything else', () => {
    expect(validateListAgentThreadsArgs({ member: 'qa' })).toMatchObject({
      status: 'error',
      error: expect.stringContaining("unknown argument(s) 'member'"),
    });
  });
});
