import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import { BrowserHostApprovals } from '../../browser/services/browser-host-approvals.service';
import { HomeAsks } from '../../machines/services/home-asks.service';
import type { OpenLink } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { ChatPermits } from './chat-permits.service';
import { HomeDoor } from './home-door.service';

const RUN = 'chat';
const LINK = { id: 'dev' } as OpenLink;
const OPEN = { kind: 'open', url: 'https://Shop.test/cart' };

let run: Record<string, unknown>;
let state: { source: object | null; unattended: string[] };
/** What the copy learns with its next look at the machine. */
let news: () => void;
let calls: { kind: string; payload: string }[];
let card: object | null;
let permits: ChatPermits;
let door: HomeDoor;
const done = vi.fn();
const browsed = vi.fn();
const senderTarget = vi.fn();

const team = (...ids: string[]) =>
  teamSnapshotOf(teamOf(ids.map((id) => member(id))));

beforeEach(() => {
  vi.resetAllMocks();
  done.mockResolvedValue('done');
  browsed.mockResolvedValue({ status: 'done', text: 'The shop' });
  senderTarget.mockResolvedValue('chat');
  run = {
    id: RUN,
    teamId: null,
    teamSnapshot: null,
    agentKind: 'claude',
    archivedAt: null,
  };
  state = { source: {}, unattended: [] };
  news = () => undefined;
  calls = [];
  card = {
    toolName: 'browser_host',
    input: { host: 'shop.test', url: OPEN.url, memberName: 'Claude' },
  };
  const runs = new MachineRuns();
  runs.add(RUN, LINK.id);
  const home = new HomeAsks({ of: () => null } as never);
  home.answers('tool', done);
  home.answers('threadMessage', done);
  home.answers('previewPage', done);
  const hosts = new BrowserHostApprovals();
  permits = new ChatPermits(
    { fork: () => null, cardOf: async () => card } as never,
    { getById: async () => run } as never,
    { callRowsOf: async () => calls } as never,
    {
      stateOf: async () => state,
      catchUp: async () => news(),
      setUnattended: async (_: string, id: string, is: boolean) => {
        state.unattended = is ? [id] : [];
      },
    } as never,
    hosts,
    {
      for: () => ({
        getConfig: () => ({ identity: { displayName: 'Claude' } }),
      }),
    } as never,
  );
  door = new HomeDoor(
    runs,
    home,
    {} as never,
    permits,
    hosts,
    { requestFrom: browsed } as never,
    { senderTarget } as never,
  );
});

const asks = (ask: object, link = LINK) =>
  door.answer(link, { runId: RUN, ask });
const tool = (memberId: string, conversationId: string | null = null) =>
  asks({
    kind: 'tool',
    name: 'create_task',
    args: {},
    memberId,
    conversationId,
  });
const browse = (op: object, memberId = SINGLE_AGENT_NODE, more = {}) =>
  asks({ kind: 'browser', memberId, op, ...more });
const press = (path: string, body: object, method = 'POST') => {
  const request = { runId: RUN, method, path, body };
  return permits.before(request).then(() => permits.after(request));
};

describe('who asks of this Mac', () => {
  it('is an agent this Mac knows in a chat it has there, whatever the machine says', async () => {
    expect(await tool(SINGLE_AGENT_NODE)).toEqual({ ok: true, value: 'done' });
    expect(await tool('someone-else')).toMatchObject({
      ok: false,
      code: 'CALLER_UNKNOWN',
    });
    expect(await tool(SINGLE_AGENT_NODE, 'no-such-call')).toMatchObject({
      ok: false,
    });
    expect(
      await door.answer({ id: 'another' } as OpenLink, {
        runId: RUN,
        ask: { kind: 'agents' },
      }),
    ).toMatchObject({ ok: false, code: 'CHAT_NOT_OF_THIS_MAC' });
    expect(done).toHaveBeenCalledOnce();
  });

  it('may be a member that joined a moment ago, in a call it was given', async () => {
    news = () => {
      run = {
        ...run,
        teamId: 'agent:lead',
        teamSnapshot: team('lead', 'mate'),
      };
      calls = [
        {
          kind: 'call_started',
          payload: JSON.stringify({ callId: 'c1', calleeNodeId: 'mate' }),
        },
      ];
    };
    expect(await tool('mate', 'c1')).toEqual({ ok: true, value: 'done' });
    expect(await tool('lead', 'c1')).toMatchObject({ ok: false });
  });

  it('is nobody of a chat that was only brought into the list, or that is put away', async () => {
    state.source = null;
    expect(await tool(SINGLE_AGENT_NODE)).toMatchObject({
      code: 'NOT_STARTED_HERE',
    });
    state.source = {};
    run.archivedAt = new Date();
    expect(await browse(OPEN)).toMatchObject({ code: 'RUN_ARCHIVED' });
    expect(done).not.toHaveBeenCalled();
    expect(browsed).not.toHaveBeenCalled();
  });

  it("draws a server's page only for a chat started here, never a chat of another or one only listed", async () => {
    const draw = { kind: 'previewPage', html: '<p>Totals</p>' };
    expect(await asks(draw)).toEqual({ ok: true, value: 'done' });

    expect(
      await door.answer({ id: 'another' } as OpenLink, {
        runId: RUN,
        ask: draw,
      }),
    ).toMatchObject({ ok: false, code: 'CHAT_NOT_OF_THIS_MAC' });
    state = { source: null, unattended: [] };
    expect(await asks(draw)).toMatchObject({
      ok: false,
      code: 'NOT_STARTED_HERE',
    });
    expect(done).toHaveBeenCalledOnce();
  });

  it('writes to another thread only from a chat that reaches threads here', async () => {
    const message = {
      kind: 'threadMessage',
      toRunId: 'other',
      text: 'Hello',
      memberId: SINGLE_AGENT_NODE,
      conversationId: null,
      replyCreditUntil: null,
    };
    expect(await asks(message)).toMatchObject({ ok: true });
    senderTarget.mockResolvedValue(null);
    expect(await asks(message)).toMatchObject({ ok: false });
    expect(done).toHaveBeenCalledOnce();
  });
});

describe('a site in the browser of this Mac', () => {
  const verdict = `/v1/chats/${RUN}/questions/card-1/verdict`;

  it('opens for the user’s own answer here alone, whatever the machine says was allowed', async () => {
    const refused = await browse(OPEN, SINGLE_AGENT_NODE, {
      allowedHosts: null,
      memberName: 'Anyone',
    });
    expect(refused).toMatchObject({ code: 'BROWSER_HOST_UNAPPROVED' });
    await press(verdict, { allow: false });
    expect(await browse(OPEN)).toMatchObject({ ok: false });
    expect(browsed).not.toHaveBeenCalled();

    await press(verdict, { allow: true });
    expect(await browse(OPEN)).toMatchObject({ ok: true });
    expect(browsed).toHaveBeenCalledWith({
      runId: RUN,
      memberName: 'Claude',
      op: OPEN,
      allowedHosts: ['shop.test'],
    });
    expect(
      await browse({ kind: 'navigate', tab: 't1', url: 'https://bank.test/' }),
    ).toMatchObject({ ok: false });
  });

  it('stays shut for the answer of a program, which only the machine could refuse', async () => {
    await press(`/v1/machine-exchange/chats/${RUN}/ask`, {
      ask: { kind: 'programAnswer', question: 'card-1', allow: true },
    });
    expect(await browse(OPEN)).toMatchObject({
      code: 'BROWSER_HOST_UNAPPROVED',
    });
  });

  it.each([{ allow: true }, { allow: true, optionId: 'session' }])(
    'is shut again when the machine did not take %j, with what was open before left open',
    async (body) => {
      const refused = async () =>
        (
          await permits.before({
            runId: RUN,
            method: 'POST',
            path: verdict,
            body,
          })
        )();
      await refused();
      expect(await browse(OPEN)).toMatchObject({ ok: false });

      await press(verdict, { allow: true });
      await refused();
      expect(await browse(OPEN)).toMatchObject({ ok: true });
    },
  );

  it('is shut by a no to the card whose yes was lost on its way', async () => {
    await permits.before({
      runId: RUN,
      method: 'POST',
      path: verdict,
      body: { allow: true },
    });
    expect(await browse(OPEN)).toMatchObject({ ok: true });
    await press(verdict, { allow: false });
    expect(await browse(OPEN)).toMatchObject({ ok: false });
  });

  it('opens by the answer to a card of its own kind', async () => {
    card = { toolName: 'ask_user_question', input: { host: 'shop.test' } };
    await press(verdict, { allow: true });
    expect(await browse(OPEN)).toMatchObject({ ok: false });
  });

  it('opens every one after “Allow for this session”', async () => {
    await press(verdict, { allow: true, optionId: 'session' });
    expect(await browse(OPEN)).toMatchObject({ ok: true });
    expect(browsed).toHaveBeenCalledWith(
      expect.objectContaining({ allowedHosts: null }),
    );
  });

  it('opens unasked for an agent the user put in Auto here, until they take it back', async () => {
    const settings = `/v1/chats/${RUN}/settings`;
    await press(settings, { approval: 'auto' }, 'PATCH');
    expect(await browse(OPEN)).toMatchObject({ ok: true });
    await press(settings, { model: 'opus' }, 'PATCH');
    expect(await browse(OPEN)).toMatchObject({ ok: true });
    await press(settings, { approval: 'ask' }, 'PATCH');
    expect(await browse(OPEN)).toMatchObject({ ok: false });
  });

  it('opens unasked for one member of a team without opening for another', async () => {
    run = { ...run, teamId: 't', teamSnapshot: team('lead', 'mate') };
    await press(
      `/v1/teams/runs/${RUN}/members/mate/approval`,
      { approval: 'auto' },
      'PUT',
    );
    expect(await browse(OPEN, 'mate')).toMatchObject({ ok: true });
    expect(await browse(OPEN, 'lead')).toMatchObject({ ok: false });
  });
});
