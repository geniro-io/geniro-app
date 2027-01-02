import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import { McpGatewayDirectory } from '../../agents/services/mcp-gateway-directory';
import { AgentKind } from '../../runs/runs.types';
import {
  chatThere,
  geniro,
  inStep,
  OTHER_PROJECT,
  PROJECT,
} from '../__tests__/mac-and-server';

const HOME = randomUUID();

it('keeps what a Mac switched off for every agent out of its chats there, by whichever sign-in, and out of no other chat', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  const [its, own] = [await chatThere(server, HOME), randomUUID()];
  const gateway = new McpGatewayDirectory(server.connections);
  const turn = async (runId: string, agent: AgentKind) => {
    const { cliOff, accountConnectionsOff } = await gateway.forTurn({
      runId,
      agent,
      memberId: 'm',
      projectId: null,
      configDir: null,
      cwd: '/srv/shop',
      memberDisabled: [],
      readOnly: false,
    });
    return { cliOff, all: accountConnectionsOff === true };
  };
  const nothing = { cliOff: [], all: false };
  // Until the Mac has said what is off there, every one is.
  expect(await turn(its, AgentKind.Claude)).toEqual({ cliOff: [], all: true });
  expect(await turn(its, AgentKind.Codex)).toEqual({
    cliOff: ['codex_apps'],
    all: false,
  });
  expect(await turn(own, AgentKind.Claude)).toEqual(nothing);

  let news = 0;
  mac.accountRulesPart.onChanged(() => (news += 1));
  mac.connections.set(AgentKind.Claude, 'claude.ai Gmail', true);
  server.connections.set(AgentKind.Claude, 'claude.ai Slack', true);
  expect(news).toBe(1);
  await inStep(mac.accountRulesPart, server.accountRulesPart, HOME);
  expect(await turn(its, AgentKind.Claude)).toEqual({
    cliOff: ['claude.ai Slack', 'claude.ai Gmail'],
    all: false,
  });
  expect(await turn(its, AgentKind.Codex)).toEqual(nothing);
  expect(await turn(own, AgentKind.Claude)).toEqual({
    cliOff: ['claude.ai Slack'],
    all: false,
  });

  mac.connections.set(AgentKind.Claude, null, true);
  await inStep(mac.accountRulesPart, server.accountRulesPart, HOME);
  await server.stores.onModuleDestroy();
  await server.stores.load();
  expect((await turn(its, AgentKind.Claude)).all).toBe(true);
});

it('works in each chat of a Mac as the GitHub account chosen there for its project, and starts nothing before that is known', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  const shop = await chatThere(server, HOME, PROJECT);
  const loose = await chatThere(server, HOME, null);
  const login = async (id: string) =>
    (await server.codeAccounts.ofRun(id))?.login ?? null;
  await expect(login(shop)).rejects.toMatchObject({
    errorCode: 'CODE_ACCOUNT_UNREADABLE',
  });

  await inStep(mac.accountRulesPart, server.accountRulesPart, HOME);
  expect([await login(shop), await login(loose)]).toEqual([null, null]);

  let news = 0;
  mac.accountRulesPart.onChanged(() => (news += 1));
  Object.assign(mac.github, {
    default: 'alex',
    projects: { [PROJECT]: 'acme', [OTHER_PROJECT]: 'not-of-this-server' },
  });
  mac.codeAccounts.defaultChanged();
  mac.projectEvents.publish({ projectId: PROJECT, reason: 'updated' } as never);
  expect(news).toBe(2);
  await inStep(mac.accountRulesPart, server.accountRulesPart, HOME);
  expect([await login(shop), await login(loose)]).toEqual(['acme', 'alex']);
  expect(
    JSON.stringify(await server.accountRulesPart.read(HOME)),
  ).not.toContain('not-of-this-server');
});

it('leaves a chat of a Mac that was let go to what the server itself allows', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  Object.assign(mac.github, { default: 'alex' });
  mac.connections.set(AgentKind.Claude, null, true);
  const its = await chatThere(server, HOME);
  await inStep(mac.accountRulesPart, server.accountRulesPart, HOME);
  server.connections.set(AgentKind.Claude, 'claude.ai Slack', true);
  expect(server.connections.offFor(AgentKind.Claude, its).all).toBe(true);

  await server.stores.erase(HOME);

  expect(await server.codeAccounts.ofRun(its)).toBeNull();
  expect(server.connections.offFor(AgentKind.Claude, its)).toEqual({
    all: false,
    names: ['claude.ai Slack'],
  });
});
