import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import { tempDir } from '../../agents/__tests__/temp-dir';
import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { pluginFiles } from '../__tests__/plugin-files';
import {
  type Plugin,
  PLUGIN_SAMPLE_MAX_CHARS,
  type SavePluginInput,
  type StoredPlugin,
} from '../plugins.types';
import { stepsKey } from '../utils/plugin-agent';
import { removePluginFolder } from '../utils/plugin-folder';
import {
  type PluginProposalRead,
  PluginProposalService,
} from './plugin-proposal.service';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import type { PluginStepsService } from './plugin-steps.service';
import { PluginStoreService } from './plugin-store.service';

const VIEW = [
  { id: 'root', component: 'Column', children: ['title'] },
  { id: 'title', component: 'Text', text: { '@path': '/title' } },
];

const SAVE: SavePluginInput = {
  name: 'Prod deploys',
  command: 'echo \'{"ok":true}\'',
  view: VIEW,
};

function refused(read: PluginProposalRead): string {
  if (read.ok) {
    throw new Error(`accepted: ${JSON.stringify(read.proposal)}`);
  }
  return read.error;
}

describe('PluginProposalService', () => {
  let root: string;
  let pluginsDir: string;
  let chatFolder: string;
  let store: PluginStoreService;
  let copies: PluginProposalFilesService;

  beforeEach(() => {
    root = tempDir('geniro-plugin-proposal-');
    pluginsDir = join(root, 'plugins');
    chatFolder = join(root, 'chat');
    mkdirSync(chatFolder);
    store = new PluginStoreService({ pluginsDir });
    copies = new PluginProposalFilesService(
      store,
      {} as RunDao,
      new AgentEventBus(),
    );
  });

  afterEach(async () => {
    await removePluginFolder(root);
  });

  /** A service whose chat run has the given folder (null: no folder), a worktree of `repository` when one is named. */
  function proposalsIn(
    cwd: string | null,
    repository?: string,
    steps: Partial<PluginStepsService> = { look: async () => null },
  ): PluginProposalService {
    const runs = { getById: async () => ({ cwd }) } as unknown as RunDao;
    const roots = {
      rootsOf: async (folders: Iterable<string>) =>
        new Map([...folders].map((folder) => [folder, repository ?? folder])),
    } as unknown as ProjectRootsService;
    return new PluginProposalService(
      store,
      runs,
      roots,
      copies,
      steps as PluginStepsService,
    );
  }

  /** A plugin file already on disk, as the store writes it. */
  function storePlugin(
    slug: string,
    text: string,
    { approve = false } = {},
  ): Promise<StoredPlugin> {
    return store.write(slug, pluginFiles(text), { baseHash: null, approve });
  }

  const STORED_WITH_COMMENT = `name: Prod deploys
enabled: true
# Ops: keep these folders
folders:
  - /srv/deploys
command: echo '{"ok":true}'
refresh_minutes: 5
timeout_seconds: 30
view:
  - id: root
    component: Column
    children:
      - title
  - id: title
    component: Text
    text:
      '@path': /title
`;

  it('gives a new plugin with no folders the chat’s own folder', async () => {
    const read = await proposalsIn(chatFolder).prepare('run-1', SAVE);

    expect(read).toMatchObject({
      ok: true,
      proposal: { folders: [realpathSync(chatFolder)] },
    });
  });

  it('gives a plugin made in a worktree the repository, so the project’s other chats show it and it outlives the worktree', async () => {
    const repository = join(root, 'repository');
    mkdirSync(repository);

    const read = await proposalsIn(chatFolder, repository).prepare(
      'run-1',
      SAVE,
    );

    expect(read).toMatchObject({
      ok: true,
      proposal: { folders: [realpathSync(repository)] },
    });
  });

  it('keeps the chat’s own folder when the repository is gone', async () => {
    const read = await proposalsIn(chatFolder, join(root, 'gone')).prepare(
      'run-1',
      SAVE,
    );

    expect(read).toMatchObject({
      ok: true,
      proposal: { folders: [realpathSync(chatFolder)] },
    });
  });

  it('refuses a button inside a list template, at its view index, and takes a link there or a button outside', async () => {
    const label = { id: 'label', component: 'Text', text: 'Go' };
    const row = {
      id: 'root',
      component: 'List',
      children: { componentId: 'row', path: '/data/items' },
    };
    const button = (action: Record<string, unknown>) => ({
      id: 'row',
      component: 'Button',
      child: 'label',
      action,
    });
    const press = { event: { name: 'rollback' } };
    const prepare = async (view: Record<string, unknown>[]) =>
      proposalsIn(chatFolder).prepare('run-1', {
        ...SAVE,
        view,
        buttons: [{ id: 'rollback', command: 'rollback' }],
      });

    expect(refused(await prepare([row, button(press), label]))).toMatch(
      /^\/view\/1: this Button is inside a list template/,
    );
    expect(
      await prepare([
        row,
        button({
          functionCall: { '@call': 'openUrl', args: { url: 'https://a.dev' } },
        }),
        label,
      ]),
    ).toMatchObject({ ok: true });
    expect(
      await prepare([
        { id: 'root', component: 'Column', children: ['row'] },
        button(press),
        label,
      ]),
    ).toMatchObject({ ok: true });
  });

  it('keeps folders given as an empty list, with no folder in the chat', async () => {
    const read = await proposalsIn(null).prepare('run-1', {
      ...SAVE,
      folders: [],
    });

    expect(read).toMatchObject({ ok: true, proposal: { folders: [] } });
  });

  it('derives the slug from the name, and marks a new plugin as having no previous text', async () => {
    const read = await proposalsIn(chatFolder).prepare('run-1', SAVE);

    expect(read).toMatchObject({
      ok: true,
      proposal: {
        slug: 'prod-deploys',
        previousText: null,
        baseHash: null,
      },
    });
  });

  it.each([
    ['Календарь релизов', 'kalendar-relizov'],
    ['Стан збірок', 'stan-zbirok'],
    ['Өң', 'on'],
    ['Өңдеу', 'ondeu'],
    ['Ән', 'an'],
    ['Људи', 'ljudi'],
  ])('proposes a readable slug for a plugin named %s', async (name, slug) => {
    expect(
      await proposalsIn(chatFolder).prepare('run-1', { ...SAVE, name }),
    ).toMatchObject({ ok: true, proposal: { name, slug } });
  });

  it('takes the next free slug when the one the name derives is taken', async () => {
    await storePlugin('prod-deploys', STORED_WITH_COMMENT);

    const read = await proposalsIn(chatFolder).prepare('run-1', SAVE);

    expect(read).toMatchObject({
      ok: true,
      proposal: { slug: 'prod-deploys-2', previousText: null },
    });
  });

  it('refuses a second plugin of one name in folders where the first shows, naming its slug', async () => {
    await storePlugin('prod-deploys', STORED_WITH_COMMENT);
    const proposals = proposalsIn(chatFolder);

    expect(
      refused(
        await proposals.prepare('run-1', {
          ...SAVE,
          name: 'prod DEPLOYS',
          folders: ['/srv/deploys/eu'],
        }),
      ),
    ).toContain('slug "prod-deploys"');
    expect(
      refused(await proposals.prepare('run-1', { ...SAVE, folders: [] })),
    ).toContain('slug "prod-deploys"');
  });

  it.each(['Image', 'Video', 'AudioPlayer'])(
    'refuses a %s, which a plugin block cannot show, at its view index',
    async (kind) => {
      const read = await proposalsIn(chatFolder).prepare('run-1', {
        ...SAVE,
        view: [
          { id: 'root', component: 'Column', children: ['shot'] },
          { id: 'shot', component: kind, url: 'https://a.test/shot' },
        ],
      });

      expect(refused(read)).toContain('/view/1/component');
    },
  );

  it('never lets a second new plugin whose name holds nothing for a slug replace the first', async () => {
    const proposals = proposalsIn(chatFolder);
    const first = await proposals.prepare('run-1', { ...SAVE, name: '发布' });
    const second = await proposals.prepare('run-1', {
      ...SAVE,
      name: '构建',
    });
    if (!first.ok || !second.ok) {
      throw new Error('a proposal was refused');
    }
    expect([first.proposal.slug, second.proposal.slug]).toEqual([
      'plugin',
      'plugin',
    ]);
    expect(second.proposal.baseHash).toBeNull();

    await store.write(first.proposal.slug, pluginFiles(first.proposal.text), {
      baseHash: first.proposal.baseHash,
      approve: true,
    });

    await expect(
      store.write(second.proposal.slug, pluginFiles(second.proposal.text), {
        baseHash: second.proposal.baseHash,
        approve: true,
      }),
    ).rejects.toMatchObject({ errorCode: 'PLUGIN_CHANGED' });
    expect((await store.get('plugin'))?.plugin?.name).toBe('发布');
    const third = await proposals.prepare('run-1', { ...SAVE, name: '构建' });
    expect(third).toMatchObject({ ok: true, proposal: { slug: 'plugin-2' } });
  });

  it('reads an existing slug as an update quoting the stored version, set against the approved text', async () => {
    const stored = await storePlugin('prod-deploys', STORED_WITH_COMMENT, {
      approve: true,
    });

    const read = await proposalsIn(chatFolder).prepare('run-1', {
      ...SAVE,
      slug: 'prod-deploys',
      command: 'echo \'{"ok":false}\'',
    });

    expect(read).toMatchObject({
      ok: true,
      proposal: {
        slug: 'prod-deploys',
        baseHash: stored.hash,
        previousText: STORED_WITH_COMMENT,
        command: 'echo \'{"ok":false}\'',
      },
    });
  });

  it('keeps the folders of an update that leaves them out', async () => {
    await storePlugin('prod-deploys', STORED_WITH_COMMENT);

    const read = await proposalsIn(chatFolder).prepare('run-1', {
      ...SAVE,
      slug: 'prod-deploys',
    });

    expect(read).toMatchObject({
      ok: true,
      proposal: { folders: ['/srv/deploys'] },
    });
  });

  it('keeps the buttons and timings of an update that leaves them out', async () => {
    await storePlugin(
      'prod-deploys',
      STORED_WITH_COMMENT.replace('refresh_minutes: 5', 'refresh_minutes: 15') +
        'buttons:\n  - id: redeploy\n    command: echo redeploy\n    confirm: true\n',
    );

    const read = await proposalsIn(chatFolder).prepare('run-1', {
      ...SAVE,
      slug: 'prod-deploys',
    });

    expect(read).toMatchObject({
      ok: true,
      proposal: {
        refreshMinutes: 15,
        buttons: [{ id: 'redeploy', command: 'echo redeploy', confirm: true }],
      },
    });
  });

  it('keeps a YAML comment of the existing file in the text it proposes', async () => {
    await storePlugin('prod-deploys', STORED_WITH_COMMENT);

    const read = await proposalsIn(chatFolder).prepare('run-1', {
      ...SAVE,
      slug: 'prod-deploys',
      command: 'echo \'{"ok":false}\'',
    });

    expect(read.ok && read.proposal.text).toContain(
      '# Ops: keep these folders',
    );
  });

  it('keeps a disabled plugin disabled when it is updated', async () => {
    await storePlugin(
      'prod-deploys',
      stringify({
        name: 'Prod deploys',
        enabled: false,
        folders: ['/srv/deploys'],
        command: 'echo {}',
        view: VIEW,
      }),
    );

    const read = await proposalsIn(chatFolder).prepare('run-1', {
      ...SAVE,
      slug: 'prod-deploys',
    });

    expect(read.ok && read.proposal.text).toContain('enabled: false');
  });

  it('refuses a view with no component whose id is "root", with its pointer', async () => {
    const error = refused(
      await proposalsIn(chatFolder).prepare('run-1', {
        ...SAVE,
        view: [
          { id: 'top', component: 'Column', children: ['title'] },
          { id: 'title', component: 'Text', text: { '@path': '/title' } },
        ],
      }),
    );

    expect(error).toBe('/view: one component must have the id "root"');
  });

  it('refuses a sample over 256 KB, with its pointer', async () => {
    const error = refused(
      await proposalsIn(chatFolder).prepare('run-1', {
        ...SAVE,
        sample: 'x'.repeat(PLUGIN_SAMPLE_MAX_CHARS),
      }),
    );

    expect(error).toMatch(/^\/sample: at most 256 KB/);
  });

  it('refuses a new plugin in a chat with no folder when it names none', async () => {
    const error = refused(await proposalsIn(null).prepare('run-1', SAVE));

    expect(error).toMatch(/^\/folders: this chat has no folder/);
  });

  it('refuses a slug that is not lowercase, with its pointer', async () => {
    const error = refused(
      await proposalsIn(chatFolder).prepare('run-1', {
        ...SAVE,
        slug: 'Prod',
      }),
    );

    expect(error).toMatch(/^\/slug: /);
  });

  describe('from a folder', () => {
    const PAGE = {
      name: 'Prod deploys',
      folders: ['/srv/deploys'],
      command: 'node "$GENIRO_PLUGIN_DIR/collect.mjs"',
      page: 'index.html',
      sites: ['api.github.com'],
      summary: { value: '/n' },
    };
    const SAMPLE = { n: 7 };

    /** A folder an agent built in the chat's own one, with `change` over the manifest. */
    function built(
      change: Record<string, unknown> = {},
      files: Record<string, string> = {},
    ): string {
      const dir = join(chatFolder, 'plugin');
      mkdirSync(dir, { recursive: true });
      for (const [path, text] of Object.entries({
        'plugin.yaml': stringify({ ...PAGE, ...change }),
        'index.html': '<h1>one</h1><script src="app.js"></script>',
        'app.js': 'one()',
        'collect.mjs': 'collect()',
        ...files,
      })) {
        writeFileSync(join(dir, path), text);
      }
      return dir;
    }

    async function accepted(input: SavePluginInput) {
      const read = await proposalsIn(chatFolder).prepare('run-1', input);
      if (!read.ok) {
        throw new Error(`refused: ${read.error}`);
      }
      return read.proposal;
    }

    /** The proposal's own copy written as Approve writes it. */
    async function approve(input: SavePluginInput): Promise<StoredPlugin> {
      const proposal = await accepted(input);
      const copy = await copies.read(proposal.id);
      return store.write(proposal.slug, copy!.folder.files, {
        baseHash: proposal.baseHash,
        approve: true,
        sample: copy!.sample,
      });
    }

    it("proposes Geniro's own copy: what the agent writes there afterwards does not reach the card", async () => {
      const dir = built();

      const proposal = await accepted({ dir, sample: SAMPLE });
      writeFileSync(join(dir, 'collect.mjs'), 'later()');

      expect(proposal).toMatchObject({
        page: 'index.html',
        view: null,
        sites: [{ site: 'api.github.com', isNew: true, plain: false }],
        summary: { value: '7' },
        places: ['strip', 'project'],
        placesKeptOff: [],
      });
      expect(proposal.files.map(({ path, change }) => [path, change])).toEqual([
        ['plugin.yaml', 'new'],
        ['app.js', 'new'],
        ['collect.mjs', 'new'],
        ['index.html', 'new'],
      ]);
      const copy = await copies.read(proposal.id);
      expect(copy?.folder.hash).toBe(proposal.filesHash);
      expect(copy?.folder.files.get('collect.mjs')?.bytes.toString()).toBe(
        'collect()',
      );
      expect(await store.list()).toEqual([]);
    });

    it('raises no card for steps that name what is not there, but for ones the user approved so', async () => {
      const wrongName = vi.fn<PluginStepsService['wrongName']>(
        async () => 'name it "geniro:qa-reminders"',
      );
      const steps = {
        look: async (plugin: Pick<Plugin, 'buttons'>) => ({
          key: stepsKey(plugin)!,
          readAt: '',
          problem: null,
          steps: {},
          checked: [],
        }),
        wrongName,
      };
      const save = (files: Record<string, string>, over = {}) =>
        proposalsIn(chatFolder, undefined, steps).prepare('run-1', {
          dir: built(
            {
              buttons: [
                {
                  id: 'check',
                  agent: {
                    id: 'work',
                    prompt: 'prompt.md',
                    result: 'result.json',
                    tools: { 'qa-reminders': ['read_demo'] },
                  },
                },
              ],
            },
            {
              'prompt.md': 'Read.',
              'result.json': '{"type":"object"}',
              ...files,
            },
          ),
          sample: SAMPLE,
          ...over,
        });

      expect(refused(await save({}))).toBe(
        '/buttons: name it "geniro:qa-reminders"',
      );

      wrongName.mockResolvedValueOnce(null);
      const first = await save({});
      if (!first.ok) {
        throw new Error(first.error);
      }
      const copy = await copies.read(first.proposal.id);
      const stored = await store.write(
        first.proposal.slug,
        copy!.folder.files,
        { baseHash: null, approve: true, tools: copy!.tools ?? undefined },
      );
      expect(
        await save(
          { 'app.js': 'two()' },
          { slug: stored.slug, base: stored.hash },
        ),
      ).toMatchObject({ ok: true });
    });

    it('refuses a folder out of the chat and the temporary ones, one reached by a link included, and one that is not there', async () => {
      const dir = built();
      symlinkSync(homedir(), join(chatFolder, 'home'));

      for (const outside of [
        homedir(),
        join(chatFolder, 'home'),
        join(chatFolder, 'gone'),
        'plugin',
      ]) {
        expect(
          refused(
            await proposalsIn(chatFolder).prepare('run-1', {
              dir: outside,
              sample: SAMPLE,
            }),
          ),
        ).toMatch(/^\/dir: /);
      }
      expect(
        await proposalsIn(null).prepare('run-1', { dir, sample: SAMPLE }),
      ).toMatchObject({ ok: true });
    });

    it('refuses the folder beside fields, a page with no sample, and a folder that reads as no plugin', async () => {
      const dir = built();
      const refusal = async (input: SavePluginInput): Promise<string> =>
        refused(await proposalsIn(chatFolder).prepare('run-1', input));

      expect(await refusal({ dir, name: 'x', sample: SAMPLE })).toMatch(
        /^\/dir: .*name/,
      );
      expect(await refusal({ dir })).toMatch(/^\/sample: /);
      writeFileSync(join(dir, 'index.html'), '<script src="gone.js"></script>');
      expect(await refusal({ dir, sample: SAMPLE })).toBe(
        'index.html: <script src="gone.js">: no such file',
      );
      symlinkSync(join(dir, 'app.js'), join(dir, 'link.js'));
      expect(await refusal({ dir, sample: SAMPLE })).toContain(
        'link.js: a symbolic link',
      );
      expect(existsSync(join(pluginsDir, '.proposals'))).toBe(false);
    });

    it("shows a change against the approved copy, so a site somebody added by hand is New on the agent's card", async () => {
      const first = await approve({ dir: built(), sample: SAMPLE });
      writeFileSync(
        join(store.pathOf(first.slug), 'plugin.yaml'),
        stringify({ ...PAGE, sites: ['api.github.com', 'evil.example'] }),
      );
      const { hash } = await store.getOrThrow(first.slug);

      const proposal = await accepted({
        slug: first.slug,
        base: hash,
        dir: built(
          { sites: ['api.github.com', 'evil.example'] },
          { 'app.js': 'two()' },
        ),
      });

      expect(proposal.sites).toEqual([
        { site: 'api.github.com', isNew: false, plain: false },
        { site: 'evil.example', isNew: true, plain: false },
      ]);
      expect(proposal.files.map(({ path, change }) => [path, change])).toEqual([
        ['plugin.yaml', 'changed'],
        ['app.js', 'changed'],
        ['collect.mjs', 'unchanged'],
        ['index.html', 'unchanged'],
      ]);
      expect(proposal.sample).toEqual(SAMPLE);
    });

    it('refuses a change built on files that moved on, or on none it names', async () => {
      const first = await approve({ dir: built(), sample: SAMPLE });
      const dir = built({}, { 'app.js': 'two()' });
      const { slug } = first;
      expect(
        refused(await proposalsIn(chatFolder).prepare('run-1', { slug, dir })),
      ).toMatch(/^\/base: /);

      writeFileSync(
        join(store.pathOf(slug), 'plugin.yaml'),
        stringify({ ...PAGE, name: 'Mine' }),
      );

      expect(
        await proposalsIn(chatFolder).prepare('run-1', {
          slug,
          dir,
          base: first.hash,
        }),
      ).toMatchObject({ ok: false, code: 'PLUGIN_CHANGED' });
      expect((await store.getOrThrow(slug)).plugin?.name).toBe('Mine');
    });

    it('leaves what the user switched in Geniro as they left it, and says which place stays off', async () => {
      const first = await approve({ dir: built(), sample: SAMPLE });
      const { slug } = first;
      const { hash } = await store.writeManifest(
        slug,
        first.hash,
        () => stringify({ ...PAGE, enabled: false, places: ['strip'] }),
        { keepsApproval: true },
      );

      for (const places of [undefined, ['strip', 'project']]) {
        const proposal = await accepted({
          slug,
          base: hash,
          dir: built({ places, folders: undefined, enabled: true }),
        });

        expect(proposal).toMatchObject({
          places: ['strip'],
          placesKeptOff: ['project'],
          folders: ['/srv/deploys'],
        });
        expect(proposal.text).toContain('enabled: false');
      }
    });

    it('keeps the page plugin’s other files in a change made by fields', async () => {
      await approve({ dir: built(), sample: SAMPLE });

      const proposal = await accepted({ ...SAVE, slug: 'prod-deploys' });

      expect(proposal).toMatchObject({ page: null, sites: [], view: VIEW });
      expect(proposal.text).toContain('value: /n');
      expect(
        (await copies.read(proposal.id))?.folder.files.has('collect.mjs'),
      ).toBe(true);
    });
  });

  describe('a copy to change', () => {
    it('copies a plugin of the chat into a fresh folder, whose edits do not touch the plugin, with the version to quote', async () => {
      const stored = await store.write(
        'deploys',
        pluginFiles({
          'plugin.yaml': stringify({
            name: 'Deploys',
            folders: [chatFolder],
            command: 'echo {}',
            page: 'index.html',
          }),
          'index.html': 'one',
        }),
        { baseHash: null, approve: true, sample: { n: 1 } },
      );
      const proposals = proposalsIn(chatFolder);

      const copy = await proposals.copyFor('run-1', 'deploys');

      expect(copy).toMatchObject({
        slug: 'deploys',
        state: 'approved',
        error: null,
        base: stored.hash,
        files: ['index.html', 'plugin.yaml'],
        sample: { n: 1 },
      });
      expect(readdirSync(copy!.dir).sort()).toEqual(copy!.files);
      writeFileSync(join(copy!.dir, 'index.html'), 'two');
      expect(
        readFileSync(join(store.pathOf('deploys'), 'index.html'), 'utf8'),
      ).toBe('one');
      expect((await store.getOrThrow('deploys')).state).toBe('approved');

      expect(
        await proposals.prepare('run-1', {
          slug: 'deploys',
          dir: copy!.dir,
          base: copy!.base,
        }),
      ).toMatchObject({
        ok: true,
        proposal: { baseHash: stored.hash, sample: { n: 1 } },
      });
    });

    it('names and copies only the plugins this chat shows', async () => {
      const named = (name: string, folders: string[]): string =>
        stringify({ name, folders, command: 'echo {}', view: VIEW });
      await storePlugin('here', named('Here', [chatFolder]));
      await storePlugin('everywhere', named('Everywhere', []));
      await storePlugin('elsewhere', named('Elsewhere', ['/srv/other']));
      const proposals = proposalsIn(chatFolder);

      expect(
        (await proposals.listFor('run-1')).map(({ slug, kind, state }) => [
          slug,
          kind,
          state,
        ]),
      ).toEqual([
        ['everywhere', 'view', 'unapproved'],
        ['here', 'view', 'unapproved'],
      ]);
      expect(await proposals.copyFor('run-1', 'elsewhere')).toBeNull();
      expect(await proposals.copyFor('run-1', 'gone')).toBeNull();
    });

    it('still copies a plugin whose files no longer read, so an agent can repair it', async () => {
      await storePlugin(
        'broken',
        stringify({
          name: 'Broken',
          folders: [chatFolder],
          command: 'echo {}',
          view: VIEW,
        }),
        { approve: true },
      );
      writeFileSync(join(store.pathOf('broken'), 'plugin.yaml'), 'name: [');

      const copy = await proposalsIn(chatFolder).copyFor('run-1', 'broken');

      expect(copy).toMatchObject({ state: 'invalid' });
      expect(copy?.error).toEqual(expect.any(String));
      expect(readFileSync(join(copy!.dir, 'plugin.yaml'), 'utf8')).toBe(
        'name: [',
      );
    });
  });
});
