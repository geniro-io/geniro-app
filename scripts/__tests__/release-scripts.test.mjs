import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { betaRefusal } from '../release/guard-beta.mjs';
import {
  passedLine,
  stableChecks,
  stableRefusals,
} from '../release/guard-stable.mjs';
import { betasToDelete } from '../release/prune-betas.mjs';
import { releaseJson } from '../release/release-json.mjs';
import { newestStableTag } from '../release/stable-tag.mjs';

let root;

function git(...args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();
}

function commit(message, file = message.replace(/\W+/g, '-')) {
  writeFileSync(join(root, file), message);
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
}

function note(date) {
  mkdirSync(join(root, 'changelog', 'releases', date), { recursive: true });
  writeFileSync(join(root, 'changelog', 'releases', date, 'notes.md'), 'Note.\n');
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `docs(release): notes ${date}`);
}

function merge(branch) {
  git('-c', 'commit.gpgsign=false', 'merge', '--no-ff', '-q', '-m', `Merge ${branch}`, branch);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'geniro release '));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.test');
  git('config', 'user.name', 'Test');
  commit('chore: start');
  git('tag', 'v1.0.0');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('stable-tag', () => {
  it('picks the newest vX.Y.Z reachable from HEAD and ignores betas', () => {
    git('switch', '-q', '-c', 'develop');
    commit('feat: a');
    git('tag', 'v1.1.0-beta.1');
    git('tag', 'v1.1.0-beta.10');
    git('switch', '-q', 'main');
    commit('fix: b');
    git('tag', 'v1.0.1');
    git('tag', 'v1.0.10');

    assert.equal(newestStableTag(root, 'HEAD'), 'v1.0.10');
    assert.equal(newestStableTag(root, 'develop'), 'v1.0.0');
  });
});

describe('guard-beta', () => {
  it('refuses a beta until develop has merged the latest stable back, and passes after', () => {
    git('switch', '-q', '-c', 'develop');
    commit('feat: a');
    git('switch', '-q', 'main');
    commit('fix: hotfix');
    git('tag', 'v1.0.1');
    git('switch', '-q', 'develop');

    assert.match(betaRefusal(root, '42'), /main has release v1\.0\.1 that develop has not merged back: merge PR #42/);

    merge('main');
    assert.equal(betaRefusal(root), null);
  });
});

describe('guard-stable', () => {
  it('refuses a release with no new note and passes once one is merged', () => {
    git('branch', 'develop');
    git('switch', '-q', 'develop');
    commit('feat: a');
    git('switch', '-q', 'main');
    merge('develop');

    const refusals = stableRefusals(root, 'develop');
    assert.equal(refusals.length, 1);
    assert.match(refusals[0], /no release note was added since v1\.0\.0/);

    git('switch', '-q', 'develop');
    note('2026-12-18');
    git('switch', '-q', 'main');
    merge('develop');
    assert.deepEqual(stableRefusals(root, 'develop'), []);
  });

  it('refuses a squashed develop once develop exists, and does not ask it of the bridge release', () => {
    note('2026-12-18');
    assert.deepEqual(stableRefusals(root, 'develop'), []);

    git('branch', 'develop');
    assert.match(stableRefusals(root, 'develop').join('\n'), /HEAD is not a merge commit/);
    assert.deepEqual(stableRefusals(root, null), []);
  });

  it('tells a hotfix where its note goes, and names only what a passing run checked', () => {
    git('branch', 'develop');
    git('switch', '-q', '-c', 'hotfix/y');
    commit('fix: urgent');
    git('switch', '-q', 'main');
    merge('hotfix/y');

    assert.match(stableRefusals(root, 'develop')[0], /on the hotfix branch itself for a hotfix/);
    assert.equal(stableChecks(root, null).mergeShape, false);
    assert.equal(stableChecks(root, 'develop').mergeShape, true);
    assert.match(passedLine(false), /merge shape was not checked/);
    assert.match(passedLine(true), /merged as a merge commit/);
  });

  it('takes a hotfix merged with a merge commit', () => {
    git('branch', 'develop');
    git('switch', '-q', '-c', 'hotfix/x');
    commit('fix: urgent');
    note('2026-12-19');
    git('switch', '-q', 'main');
    merge('hotfix/x');

    assert.deepEqual(stableRefusals(root, 'develop'), []);
  });
});

describe('release-json', () => {
  it('names the highest beta the stable contains, and null when it holds none', () => {
    git('switch', '-q', '-c', 'develop');
    commit('feat: a');
    git('tag', 'v1.1.0-beta.2');
    commit('feat: b');
    git('tag', 'v1.1.0-beta.10');
    commit('feat: c');
    git('tag', 'v1.1.0-beta.11');
    git('switch', '-q', 'main');
    git('-c', 'commit.gpgsign=false', 'merge', '--no-ff', '-q', '-m', 'Merge', 'v1.1.0-beta.10');
    git('tag', 'v1.1.0');

    assert.deepEqual(releaseJson(root, 'v1.1.0'), {
      version: '1.1.0',
      containsBeta: '1.1.0-beta.10',
    });
    assert.deepEqual(releaseJson(root, 'v1.0.0'), {
      version: '1.0.0',
      containsBeta: null,
    });
    assert.throws(() => releaseJson(root, 'v1.1.0-beta.2'), /is not a vX.Y.Z tag/);
  });
});

describe('prune-betas', () => {
  it('keeps the newest five betas and never a stable or another pre-release', () => {
    const releases = [
      ...Array.from({ length: 8 }, (_, i) => ({
        tagName: `v1.1.0-beta.${i + 1}`,
        isPrerelease: true,
      })),
      { tagName: 'v1.0.0', isPrerelease: false },
      { tagName: 'v1.0.1', isPrerelease: true },
      { tagName: 'search-model-v1', isPrerelease: true },
      { tagName: 'v0.9.0-beta.1', isPrerelease: false },
    ];

    assert.deepEqual(betasToDelete(releases), [
      'v1.1.0-beta.3',
      'v1.1.0-beta.2',
      'v1.1.0-beta.1',
    ]);
  });
});
