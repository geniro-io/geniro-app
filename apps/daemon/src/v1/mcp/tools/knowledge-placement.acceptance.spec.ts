import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  knowledgeWorld,
  PROJECT_A,
  SHARED_TEAM,
  WORLD_RUNS,
  type WorldRun,
} from '../../knowledge/__tests__/knowledge-world';
import type { KnowledgeConfig } from '../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
  MEMBER_ID,
  RUN_ID,
} from '../code-mode/__tests__/execute-harness';
import { describeFunction, offeredFunctions } from '../code-mode/api-catalog';
import { ScriptSandbox } from '../code-mode/script-sandbox';
import type { McpCallContext } from '../mcp.types';
import { CALL, ownPlacesOnly } from './__tests__/knowledge-tool-fixtures';
import type { KnowledgeToolGates } from './knowledge-mcp-tool';
import { KnowledgeReadTool } from './knowledge-read/knowledge-read.tool';
import { KnowledgeSaveTool } from './knowledge-save/knowledge-save.tool';
import { KnowledgeSearchTool } from './knowledge-search/knowledge-search.tool';

type Tool = 'knowledge_search' | 'knowledge_read' | 'knowledge_save';

const GUIDE = {
  title: 'Release steps',
  whenToRead: 'Cutting a release.',
  body: 'Run the checks, then tag the release.',
  reason: 'The runs needed it.',
};

const PLACE_REFUSAL =
  'INVALID_DOCUMENT: say who reads it — place: "project" (whoever works in this run\'s project), "team" (this run\'s team in every project) or "global" (every agent everywhere). A document\'s place does not change later.';

const PLACE_REFUSAL_NO_TEAM =
  'INVALID_DOCUMENT: say who reads it — place: "project" (whoever works in this run\'s project) or "global" (every agent everywhere). A document\'s place does not change later.';

const PLACE_REFUSAL_GLOBAL_ONLY =
  'INVALID_DOCUMENT: say who reads it — place: "global" (every agent everywhere). A document\'s place does not change later.';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

/** The team member a script runs as: the shared team's run in the first project. */
const SCRIPT_RUN = { id: RUN_ID, teamId: SHARED_TEAM, projectId: PROJECT_A };

function toolsOf(knowledge: KnowledgeService, gates: KnowledgeToolGates) {
  return [
    new KnowledgeSearchTool(knowledge, gates),
    new KnowledgeReadTool(knowledge, gates),
    new KnowledgeSaveTool(knowledge, gates, {
      carryOut: () => Promise.reject(new Error('unused')),
    }),
  ];
}

/** An ordinary chat the user started may name a team; a team member or a background chat may not. */
function gatesOf(run: string): KnowledgeToolGates {
  const gates = ownPlacesOnly();
  if (run.startsWith('chat-')) {
    gates.teamGate.register(run, MEMBER_ID, {
      runId: run,
      runTeam: 'start',
      namesTeams: true,
    });
  } else if (run === WORLD_RUNS.background) {
    gates.teamGate.register(run, MEMBER_ID, { runId: run, runTeam: 'start' });
  }
  return gates;
}

async function world(agentWrites: KnowledgeConfig['agentWrites'] = 'direct') {
  const built = await knowledgeWorld({ agentWrites, runs: [SCRIPT_RUN] });
  const { knowledge } = built;

  const call = async (
    run: WorldRun | typeof RUN_ID,
    name: Tool,
    args: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }> => {
    const context: McpCallContext = {
      ...CALL,
      runId: run,
      memberId: MEMBER_ID,
      caller: MEMBER_ID,
    };
    const tool = toolsOf(knowledge, gatesOf(run)).find(
      (candidate) => candidate.name === name,
    );
    if (tool === undefined) {
      throw new Error(`no tool ${name}`);
    }
    const answer = await tool.call(name, args, context);
    const [content] = answer.content;
    return {
      text: content?.type === 'text' ? content.text : '',
      isError: answer.isError === true,
    };
  };

  /** The same call made from inside an `execute` script, as code mode makes it. */
  const script = async (
    name: Tool,
    args: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }> => {
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(
      sandbox,
      modes,
      toolsOf(knowledge, gatesOf(RUN_ID)),
    );
    lendSink(codeMode);
    const reply = await executeCall(
      server,
      `try {
        return { text: await geniro.${name}(${JSON.stringify(args)}), isError: false };
      } catch (error) {
        return { text: error.message, isError: true };
      }`,
    );
    return executeAnswerOf(reply).result as { text: string; isError: boolean };
  };

  const places = async () =>
    (await built.documents()).map(({ place, handle, rev, status }) => [
      place,
      handle,
      rev,
      status,
    ]);

  return { ...built, call, script, places };
}

describe('knowledge filed by who reads it, one team serving two projects', () => {
  let opened: Awaited<ReturnType<typeof world>> | null = null;
  const open = async (agentWrites?: KnowledgeConfig['agentWrites']) => {
    opened = await world(agentWrites);
    return opened;
  };
  afterEach(async () => {
    await opened?.close();
    opened = null;
  });

  it('B1 files a team procedure in the team, which its run in the other project reads', async () => {
    const { call, places } = await open();
    const saved = await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      ...GUIDE,
      place: 'team',
    });
    expect(saved.isError).toBe(false);
    expect(await places()).toEqual([
      [`team:${SHARED_TEAM}`, 'release-steps', 1, 'active'],
    ]);
    expect(
      (
        await call(WORLD_RUNS.teamInB, 'knowledge_read', {
          handle: 'release-steps',
        })
      ).text,
    ).toContain(GUIDE.body);
  });

  it('B2 files a stand instruction in the project, which the team in the other project does not see', async () => {
    const { call, places } = await open();
    await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      title: 'Stand start',
      whenToRead: 'Starting the stand.',
      body: 'Boot the stand before the checks.',
      reason: 'r',
      place: 'project',
    });
    expect(await places()).toEqual([
      [`project:${PROJECT_A}`, 'stand-start', 1, 'active'],
    ]);
    expect(
      await call(WORLD_RUNS.teamInB, 'knowledge_read', {
        handle: 'stand-start',
      }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining('NOT_FOUND'),
    });
  });

  it('B3 files what holds everywhere in Global, read from a chat in no project', async () => {
    const { call, places } = await open();
    await call(WORLD_RUNS.chatInA, 'knowledge_save', {
      ...GUIDE,
      place: 'global',
    });
    expect(await places()).toEqual([['global', 'release-steps', 1, 'active']]);
    expect(
      (
        await call(WORLD_RUNS.chatNowhere, 'knowledge_read', {
          handle: 'release-steps',
        })
      ).isError,
    ).toBe(false);
  });

  it('B4 refuses a new document that names no place, writes nothing, and files one in a team the call names', async () => {
    const { call, knowledge, places } = await open();
    expect(await call(WORLD_RUNS.teamInA, 'knowledge_save', GUIDE)).toEqual({
      isError: true,
      text: PLACE_REFUSAL,
    });
    expect(await call(WORLD_RUNS.chatInA, 'knowledge_save', GUIDE)).toEqual({
      isError: true,
      text: PLACE_REFUSAL_NO_TEAM,
    });
    expect(await call(WORLD_RUNS.chatNowhere, 'knowledge_save', GUIDE)).toEqual(
      { isError: true, text: PLACE_REFUSAL_GLOBAL_ONLY },
    );
    expect(
      await knowledge.save(
        {
          kind: 'agent',
          runId: WORLD_RUNS.chatInA,
          memberId: MEMBER_ID,
          agentKind: 'claude',
          model: null,
        },
        { ...GUIDE },
        { projectId: 'p-beta', teamSlug: null },
        { elsewhere: true },
      ),
    ).toEqual({
      kind: 'refused',
      code: 'INVALID_DOCUMENT',
      reason:
        'say who reads it — place: "project" (whoever works in project `p-beta`) or "global" (every agent everywhere). A document\'s place does not change later.',
    });
    expect(await places()).toEqual([]);

    const named = await call(WORLD_RUNS.chatInA, 'knowledge_save', {
      ...GUIDE,
      team: SHARED_TEAM,
    });
    expect(named.isError).toBe(false);
    expect(await places()).toEqual([
      [`team:${SHARED_TEAM}`, 'release-steps', 1, 'active'],
    ]);
  });

  it('B5 refuses team material from a chat with no team, and never files it in Global instead', async () => {
    const { call, places } = await open();
    expect(
      await call(WORLD_RUNS.chatInA, 'knowledge_save', {
        ...GUIDE,
        place: 'team',
      }),
    ).toEqual({
      isError: true,
      text: 'NO_TEAM: no team here — save it with place: "project" (whoever works in this run\'s project) or "global" (every agent everywhere)',
    });
    expect(await places()).toEqual([]);
  });

  it('B6 takes no team from a chat no user started', async () => {
    const { call, places } = await open();
    expect(
      await call(WORLD_RUNS.background, 'knowledge_save', {
        ...GUIDE,
        team: SHARED_TEAM,
      }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining('INVALID_ARGS'),
    });
    expect(await places()).toEqual([]);
  });

  it('B7 refuses a place beside a handle, and the description promises no move', async () => {
    const { call, knowledge } = await open();
    await knowledge.create({ ...GUIDE, place: `project:${PROJECT_A}` });
    expect(
      await call(WORLD_RUNS.teamInA, 'knowledge_save', {
        handle: 'release-steps',
        rev: 1,
        edits: [{ find: 'Run', replace: 'Pass' }],
        place: 'team',
        reason: 'r',
      }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining('place only files a new document'),
    });
    const [listing] = new KnowledgeSaveTool(knowledge, ownPlacesOnly(), {
      carryOut: () => Promise.reject(new Error('unused')),
    }).list({ ...CALL, runId: WORLD_RUNS.teamInA });
    expect(listing?.description).toContain(
      "A document's place is set when it is created and nothing changes it; no call of yours archives or deletes one.",
    );
    expect(listing?.description).not.toMatch(
      /\bmove(s|d)? (it|the document) to\b/i,
    );
  });

  it('B8 re-files under a new handle in the team while the source stays as it was until the user archives it', async () => {
    const { call, knowledge, places } = await open();
    const source = await knowledge.create({
      place: `project:${PROJECT_A}`,
      handle: 'stand-notes',
      title: 'Stand notes',
      whenToRead: 'Starting the stand.',
      body: 'Every crew run boots the stand first.',
    });
    expect(source.kind).toBe('applied');
    const target = await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      title: 'Crew stand notes',
      whenToRead: 'Starting the stand.',
      body: 'Every crew run boots the stand first.',
      reason: 'The user asked to move it to the team.',
      place: 'team',
    });
    expect(target).toEqual({
      isError: false,
      text: `Saved \`crew-stand-notes\` at rev 1. Agents read it now, marked unreviewed.\n\`stand-notes\` (project \`p-alpha\`, rev 1) already holds this text: this is a second copy of it, right only as a move the user asked for. If they did, change every line that names \`stand-notes\`, then ask them to archive it on the Knowledge page. If they did not, tell them now and ask which of the two to keep.`,
    });
    expect(
      (
        await call(WORLD_RUNS.teamInB, 'knowledge_read', {
          handle: 'crew-stand-notes',
        })
      ).text,
    ).toContain('boots the stand first');
    expect(await places()).toEqual([
      [`project:${PROJECT_A}`, 'stand-notes', 1, 'active'],
      [`team:${SHARED_TEAM}`, 'crew-stand-notes', 1, 'active'],
    ]);
  });

  it('B8b files a team document again in Global, and names the team copy it repeats', async () => {
    const { call, knowledge, places } = await open();
    await knowledge.create({
      ...GUIDE,
      place: `team:${SHARED_TEAM}`,
      handle: 'crew-release',
      title: 'Crew release',
    });
    expect(
      await call(WORLD_RUNS.teamInA, 'knowledge_save', {
        ...GUIDE,
        place: 'global',
      }),
    ).toEqual({
      isError: false,
      text: `Saved \`release-steps\` at rev 1. Agents read it now, marked unreviewed.\n\`crew-release\` (team \`crew\`, rev 1) already holds this text: this is a second copy of it, right only as a move the user asked for. If they did, change every line that names \`crew-release\`, then ask them to archive it on the Knowledge page. If they did not, tell them now and ask which of the two to keep.`,
    });
    expect(await places()).toEqual([
      ['global', 'release-steps', 1, 'active'],
      [`team:${SHARED_TEAM}`, 'crew-release', 1, 'active'],
    ]);
  });

  it('B8c names a copy under the same title and text once, as a copy', async () => {
    const { call, knowledge } = await open();
    await knowledge.create({ ...GUIDE, place: `team:${SHARED_TEAM}` });
    expect(
      await call(WORLD_RUNS.teamInA, 'knowledge_save', {
        ...GUIDE,
        place: 'global',
      }),
    ).toEqual({
      isError: false,
      text: `Saved \`release-steps-2\` at rev 1. Agents read it now, marked unreviewed.\n\`release-steps\` (team \`crew\`, rev 1) already holds this text: this is a second copy of it, right only as a move the user asked for. If they did, change every line that names \`release-steps\`, then ask them to archive it on the Knowledge page. If they did not, tell them now and ask which of the two to keep.`,
    });
  });

  it('B9 a move repeated after it stopped half way leaves one copy and the source in place', async () => {
    const { call, knowledge, places } = await open();
    await knowledge.create({
      place: `project:${PROJECT_A}`,
      handle: 'stand-notes',
      title: 'Stand notes',
      whenToRead: 'Starting the stand.',
      body: 'Every crew run boots the stand first.',
    });
    const move = {
      title: 'Crew stand notes',
      whenToRead: 'Starting the stand.',
      body: 'Every crew run boots the stand first.',
      reason: 'The user asked to move it to the team.',
      place: 'team',
    };
    await call(WORLD_RUNS.teamInA, 'knowledge_save', move);
    expect(await call(WORLD_RUNS.teamInA, 'knowledge_save', move)).toEqual({
      isError: false,
      text: 'Already saved: `crew-stand-notes` (rev 1, team `crew`) holds this text. Nothing new was written; use that handle.',
    });
    expect(await places()).toEqual([
      [`project:${PROJECT_A}`, 'stand-notes', 1, 'active'],
      [`team:${SHARED_TEAM}`, 'crew-stand-notes', 1, 'active'],
    ]);
  });

  it('B10 never names an identical document in a place the call cannot read', async () => {
    const { call, knowledge, places } = await open();
    await knowledge.create({
      ...GUIDE,
      place: 'team:other-crew',
      handle: 'hidden-steps',
    });
    await knowledge.create({
      ...GUIDE,
      place: 'project:p-beta',
      handle: 'beta-steps',
    });
    for (const [run, place] of [
      [WORLD_RUNS.chatInA, 'project'],
      [WORLD_RUNS.teamInA, 'team'],
    ] as const) {
      const saved = await call(run, 'knowledge_save', { ...GUIDE, place });
      expect(saved.isError).toBe(false);
      expect(saved.text).not.toMatch(
        /hidden-steps|beta-steps|other-crew|p-beta/,
      );
    }
    expect(await places()).toHaveLength(4);
  });
});

describe('knowledge duplicates stopped before the write', () => {
  let opened: Awaited<ReturnType<typeof world>> | null = null;
  const open = async (agentWrites?: KnowledgeConfig['agentWrites']) => {
    opened = await world(agentWrites);
    return opened;
  };
  afterEach(async () => {
    await opened?.close();
    opened = null;
  });

  const GLOBAL_COPY =
    'Not saved: `release-steps` in Global (rev 1) already holds this text, and the readers you named see it. To add what differs for them, save only the difference and name `release-steps` in it.';

  it('D-1 refuses the team a copy of a Global reference under the same title, naming it', async () => {
    const { call, knowledge, places } = await open();
    await knowledge.create({ ...GUIDE, place: 'global' });
    expect(
      await call(WORLD_RUNS.teamInA, 'knowledge_save', {
        ...GUIDE,
        place: 'team',
      }),
    ).toEqual({ isError: true, text: GLOBAL_COPY });
    expect(await places()).toEqual([['global', 'release-steps', 1, 'active']]);
  });

  it('D-2 refuses the same copy under a reworded title', async () => {
    const { call, knowledge, places } = await open();
    await knowledge.create({ ...GUIDE, place: 'global' });
    expect(
      await call(WORLD_RUNS.teamInA, 'knowledge_save', {
        ...GUIDE,
        title: 'How the crew cuts a release',
        whenToRead: 'Before tagging.',
        place: 'team',
      }),
    ).toEqual({ isError: true, text: GLOBAL_COPY });
    expect(await places()).toHaveLength(1);
  });

  it('D-3 files a document of another purpose under the same title, naming the one alike', async () => {
    const { call, knowledge, places } = await open();
    await knowledge.create({ ...GUIDE, place: 'global' });
    const saved = await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      ...GUIDE,
      body: 'The crew signs the release notes before the tag.',
      place: 'team',
    });
    expect(saved).toEqual({
      isError: false,
      text: 'Saved `release-steps-2` at rev 1. Agents read it now, marked unreviewed.\n`release-steps` (Global) has the same title: if both describe the same thing, tell the user which one to keep; if not, say in each whenToRead how they differ.',
    });
    expect(await places()).toEqual([
      ['global', 'release-steps', 1, 'active'],
      [`team:${SHARED_TEAM}`, 'release-steps-2', 1, 'active'],
    ]);
  });

  it('D-4 an addition for the same readers changes only the source revision', async () => {
    const { call, places } = await open();
    await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      ...GUIDE,
      place: 'team',
    });
    await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      handle: 'release-steps',
      rev: 1,
      edits: [
        {
          find: 'tag the release.',
          replace: 'tag the release and push the tag.',
        },
      ],
      reason: 'r',
    });
    expect(await places()).toEqual([
      [`team:${SHARED_TEAM}`, 'release-steps', 2, 'active'],
    ]);
  });

  it('D-5 a stale revision is read again, never copied', async () => {
    const { call, places } = await open();
    await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      ...GUIDE,
      place: 'team',
    });
    expect(
      (
        await call(WORLD_RUNS.teamInA, 'knowledge_save', {
          handle: 'release-steps',
          rev: 0,
          edits: [{ find: 'Run', replace: 'Pass' }],
          reason: 'r',
        })
      ).text,
    ).toContain('Not saved: `release-steps` is at rev 1 now');
    expect(await places()).toEqual([
      [`team:${SHARED_TEAM}`, 'release-steps', 1, 'active'],
    ]);
  });

  it('D-6 a save sent again after a failure answers the same handle, and a change already waiting writes no second one', async () => {
    const { call, knowledge, places } = await open('review');
    await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      ...GUIDE,
      place: 'team',
    });
    expect(
      await call(WORLD_RUNS.teamInA, 'knowledge_save', {
        ...GUIDE,
        place: 'team',
      }),
    ).toEqual({
      isError: false,
      text: "Already proposed: `release-steps` (rev 0, team `crew`) holds this text and waits for the user's review on the Knowledge page. Nothing new was written. Until they approve it no agent can read or change it: name it in no instruction yet, and tell the user it waits for them.",
    });

    const live = await knowledge.create({
      place: `team:${SHARED_TEAM}`,
      handle: 'stand-start',
      title: 'Stand start',
      whenToRead: 'Starting the stand.',
      body: 'Boot first.',
    });
    if (live.kind !== 'applied') {
      throw new Error('not created');
    }
    const change = {
      handle: 'stand-start',
      rev: 1,
      edits: [{ find: 'Boot first.', replace: 'Boot first, then seed.' }],
      reason: 'r',
    };
    await call(WORLD_RUNS.teamInA, 'knowledge_save', change);
    expect(await call(WORLD_RUNS.teamInA, 'knowledge_save', change)).toEqual({
      isError: false,
      text: "Already proposed: the same change to `stand-start` waits for the user's review. Nothing new was written.",
    });
    const pending = (
      await knowledge.revisions(live.document.id)
    ).revisions.filter((revision) => revision.status === 'pending');
    expect(pending).toHaveLength(1);
    expect(await places()).toHaveLength(2);
  });

  it('D-6b a save of what another run already proposed names that proposal, which no agent can read yet', async () => {
    const { call, knowledge, places } = await open('review');
    await call(WORLD_RUNS.teamInB, 'knowledge_save', {
      ...GUIDE,
      place: 'team',
    });
    const repeated = await call(WORLD_RUNS.teamInA, 'knowledge_save', {
      ...GUIDE,
      title: 'How the crew releases',
      place: 'team',
    });
    expect(repeated).toEqual({
      isError: false,
      text: "Already proposed: `release-steps` (rev 0, team `crew`) holds this text and waits for the user's review on the Knowledge page. Nothing new was written. Until they approve it no agent can read or change it: name it in no instruction yet, and tell the user it waits for them.",
    });
    expect(await places()).toEqual([
      [`team:${SHARED_TEAM}`, 'release-steps', 0, 'proposed'],
    ]);
    expect(
      await knowledge.checkRecommended({
        kind: 'add',
        place: `team:${SHARED_TEAM}`,
        title: 'Crew release',
        whenToRead: 'Before tagging.',
        body: GUIDE.body,
        reason: 'r',
      }),
    ).toEqual({
      kind: 'refused',
      code: 'DUPLICATE_DOCUMENT',
      reason:
        "`release-steps` in team `crew` (rev 0) already holds this text and waits for the user's review: no agent can read or change it until they approve it. Add no copy and name it in no instruction yet; say in your reply that it waits for the user.",
    });
  });

  it('D-7 refuses a knowledge item that adds what a document its readers see already holds, before any card', async () => {
    const { knowledge } = await open();
    await knowledge.create({ ...GUIDE, place: 'global' });
    expect(
      await knowledge.checkRecommended({
        kind: 'add',
        place: `team:${SHARED_TEAM}`,
        title: 'Crew release',
        whenToRead: 'Before tagging.',
        body: GUIDE.body,
        reason: 'r',
      }),
    ).toEqual({
      kind: 'refused',
      code: 'DUPLICATE_DOCUMENT',
      reason:
        '`release-steps` in Global (rev 1) already holds this text: change that document instead of adding a copy.',
    });
  });

  it('D-8 answers a script exactly as a direct call, and leaves the same documents', async () => {
    const steps: [string, Record<string, unknown>][] = [
      ['a copy of Global', { ...GUIDE, place: 'team' }],
      ['a reworded copy', { ...GUIDE, title: 'Crew release', place: 'team' }],
      [
        'another purpose',
        { ...GUIDE, body: 'Sign the notes first.', place: 'team' },
      ],
      [
        'the same again',
        { ...GUIDE, body: 'Sign the notes first.', place: 'team' },
      ],
      ['no place', { ...GUIDE, body: 'Something new.' }],
      [
        'a project text filed again for the team',
        {
          title: 'Stand',
          whenToRead: 'Starting the stand.',
          body: 'Boot the stand first.',
          place: 'team',
          reason: 'r',
        },
      ],
    ];
    const runAll = async (via: 'direct' | 'script') => {
      const opened = await world();
      try {
        await opened.knowledge.create({ ...GUIDE, place: 'global' });
        await opened.knowledge.create({
          place: `project:${PROJECT_A}`,
          handle: 'stand-boot',
          title: 'Stand boot',
          whenToRead: 'Starting the stand.',
          body: 'Boot the stand first.',
        });
        const answers: { text: string; isError: boolean }[] = [];
        for (const [, args] of steps) {
          answers.push(
            via === 'direct'
              ? await opened.call(RUN_ID, 'knowledge_save', args)
              : await opened.script('knowledge_save', args),
          );
        }
        return { answers, places: await opened.places() };
      } finally {
        await opened.close();
      }
    };
    const direct = await runAll('direct');
    expect(direct.answers.map(({ isError }) => isError)).toEqual([
      true,
      true,
      false,
      false,
      true,
      false,
    ]);
    expect(direct.answers.at(-1)?.text).toContain(
      '`stand-boot` (project `p-alpha`, rev 1) already holds this text',
    );
    expect(await runAll('script')).toEqual(direct);
  });

  it('D-9 describes each knowledge tool to a script exactly as its listing does', async () => {
    const { knowledge } = await open();
    for (const gates of [ownPlacesOnly(), gatesOf(WORLD_RUNS.chatInA)]) {
      const context = {
        ...CALL,
        runId: WORLD_RUNS.chatInA,
        memberId: MEMBER_ID,
      };
      const tools = toolsOf(knowledge, gates);
      const functions = offeredFunctions(tools, context);
      for (const tool of tools) {
        const [listing] = tool.list(context);
        const fn = functions.get(tool.name);
        expect(listing).toBeDefined();
        expect(fn).toBeDefined();
        if (listing === undefined || fn === undefined) {
          continue;
        }
        expect(
          describeFunction(tool.name, fn).endsWith(
            `\n\n${listing.description}`,
          ),
        ).toBe(true);
      }
    }
  });
});
