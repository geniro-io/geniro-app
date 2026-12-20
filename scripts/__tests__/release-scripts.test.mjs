import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { betaRefusal } from '../release/guard-beta.mjs';
import {
  passedLine,
  stableChecks,
  stableRefusals,
} from '../release/guard-stable.mjs';
import { betasToDelete } from '../release/prune-betas.mjs';
import { releaseJson } from '../release/release-json.mjs';
import { semanticOutcome } from '../release/semantic-outcome.mjs';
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

describe('semantic-outcome', () => {
  const FIXTURES = fileURLToPath(new URL('./fixtures/semantic-release/', import.meta.url));
  const SCRIPT = fileURLToPath(new URL('../release/semantic-outcome.mjs', import.meta.url));
  const fixture = (name) => readFileSync(join(FIXTURES, `${name}.txt`), 'utf8');
  const BEHIND = "The local branch develop is behind the remote one, therefore a new version won't be published.";

  it('reads a run queued behind a newer push as nothing to release', () => {
    for (const run of ['50639595690', '50642101290', '50642173295']) {
      assert.deepEqual(semanticOutcome(fixture(`${run}-behind-develop`)), { released: false, reason: BEHIND });
    }
  });

  it('reads a run with no relevant commits as nothing to release', () => {
    assert.deepEqual(semanticOutcome(fixture('49015917869-no-relevant-changes')), {
      released: false,
      reason: 'There are no relevant changes, so no new version is released.',
    });
  });

  it('reads a branch semantic-release does not publish from as nothing to release', () => {
    const output =
      '[1:00:00 PM] [semantic-release] › ℹ  This test run was triggered on the branch feat/x, while semantic-release is configured to only publish from main, develop, therefore a new version won’t be published.\n';
    assert.equal(semanticOutcome(output).released, false);
  });

  it('reads the tag a beta or a stable release created', () => {
    assert.deepEqual(semanticOutcome(fixture('50642201021-released-beta')), { released: true, tag: 'v1.450.0-beta.34' });
    assert.deepEqual(semanticOutcome(fixture('50639642786-released-beta')), { released: true, tag: 'v1.450.0-beta.33' });
    assert.deepEqual(semanticOutcome(fixture('50087258679-released-stable')), { released: true, tag: 'v1.449.0' });
  });

  it('reads only semantic-release log lines, never a commit message quoting one', () => {
    const quoted = `${fixture('50642173295-behind-develop')}Created tag v9.9.9\n  [1:00:00 PM] [semantic-release] › ✔  Created tag v9.9.9\n`;
    assert.deepEqual(semanticOutcome(quoted), { released: false, reason: BEHIND });
  });

  it('fails on output that shows neither a created tag nor a known reason to skip', () => {
    assert.throws(() => semanticOutcome(''), /without a "Created tag" line or a known reason/);
    const dryRun =
      '[1:00:00 PM] [semantic-release] › ⚠  Skip v1.2.3 tag creation in dry-run mode\n[1:00:00 PM] [semantic-release] › ✔  Published release 1.2.3 on default channel\n';
    assert.throws(() => semanticOutcome(dryRun), /without a "Created tag" line/);
  });

  it('prints the step output, and exits 1 with an error annotation on unknown output', () => {
    const run = (path) =>
      execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', SCRIPT, path], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    assert.equal(run(join(FIXTURES, '50639595690-behind-develop.txt')), 'released=false\n');
    assert.equal(run(join(FIXTURES, '50642201021-released-beta.txt')), 'released=true\n');

    const unknown = join(root, 'unknown.log');
    writeFileSync(unknown, '$ ./scripts/up-versions.sh\n');
    assert.throws(
      () => run(unknown),
      (err) => err.status === 1 && err.stdout === '' && /^::error::semantic-release exited 0/.test(err.stderr),
    );
  });
});
