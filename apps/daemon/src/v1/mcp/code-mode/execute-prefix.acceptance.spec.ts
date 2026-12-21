import { afterAll, describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
  listingOf,
  post,
  rpc,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

describe('execute — the geniro. prefix the index lines leave out', () => {
  it('tells the agent a bare name is not defined, and a script that writes a bare name fails before any call goes out while the same call with geniro. runs', async () => {
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes);
    lendSink(codeMode);

    const description =
      listingOf(await post(server, rpc('tools/list', {})))[0]?.description ??
      '';
    const bare = executeAnswerOf(
      await executeCall(server, 'return await list_tasks({});'),
    );
    const written = executeAnswerOf(
      await executeCall(server, 'return await geniro.list_tasks({});'),
    );

    expect(description).toContain('a bare `<name>(input)` is not defined');
    expect(description).toMatch(/^list_tasks\(input\)$/m);
    expect(bare.error).toMatchObject({ kind: 'runtime' });
    expect(bare.error?.message).toContain("'list_tasks' is not defined");
    expect(bare.calls).toBe(0);
    expect(written.error).toBeUndefined();
    expect(written.calls).toBe(1);
  });
});
