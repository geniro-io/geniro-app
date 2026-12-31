import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { git } from './worktree-service-repo';

/** A stand-in for git-lfs as a filter; it notes each file it cleans or gives its content. */
const FILTER = `
const fs = require('node:fs');
const path = require('node:path');
const [mode, name] = process.argv.slice(2);
const at = (root, oid) => path.join(__dirname, root, oid.slice(0, 2), oid.slice(2, 4), oid);
const input = fs.readFileSync(0);
const excluded = [[], ['--file', '.lfsconfig']].some((source) =>
  require('node:child_process').spawnSync('git', ['config', ...source, '--get', 'lfs.fetchexclude'], { encoding: 'utf8' }).stdout.trim() === name);
if (mode === 'smudge' && (excluded || process.env.GIT_LFS_SKIP_SMUDGE === '1')
  || mode === 'clean' && input.toString().startsWith('version https://git-lfs')) {
  process.stdout.write(input);
} else {
  fs.appendFileSync(path.join(__dirname, mode + '.log'), name + '\\n');
  if (mode === 'clean') {
    const oid = require('node:crypto').createHash('sha256').update(input).digest('hex');
    process.stdout.write('version https://git-lfs.github.com/spec/v1\\noid sha256:' + oid + '\\nsize ' + input.length + '\\n');
  } else {
    const oid = /sha256:(\\w+)/.exec(input.toString())[1];
    const held = [at('objects', oid), at('server', oid)].find((file) => fs.existsSync(file));
    if (held === undefined) {
      process.stderr.write('Error downloading object: ' + name + ' (' + oid.slice(0, 7) + '): Smudge error: Error downloading ' + name + ' (' + oid + '): [404] ' + oid + ' does not exist on the server\\n');
      process.exit(2);
    }
    process.stdout.write(fs.readFileSync(held));
  }
}
`;

/** A second git read the index in is one it reads such a file again for. */
const PUT_AT = new Date('2026-01-01T00:00:00Z');

export interface LfsRepo {
  store: string;
  /** Takes the content of a file out of the store, and leaves it on the server or nowhere. */
  drop: (content: string, left: 'on the server' | 'nowhere') => void;
  /** The files the filter gave their content since the last call. */
  smudged: () => string[];
  /** The files the filter read whole since the last call. */
  cleaned: () => string[];
}

/** Commits `files` to the repository as git-lfs keeps them: pointers, with their content in the store. */
export function addLfsFiles(
  repo: string,
  files: Record<string, string>,
): LfsRepo {
  const lfs = join(repo, '.git', 'lfs');
  const script = join(lfs, 'filter.cjs');
  const objectIn = (root: string, content: string): string => {
    const oid = createHash('sha256').update(content).digest('hex');
    return join(lfs, root, oid.slice(0, 2), oid.slice(2, 4), oid);
  };
  const put = (root: string, content: string): void => {
    const path = objectIn(root, content);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    utimesSync(path, PUT_AT, PUT_AT);
  };
  const taken = (mode: string): string[] => {
    const log = join(lfs, `${mode}.log`);
    const names = existsSync(log)
      ? readFileSync(log, 'utf8').split('\n').filter(Boolean)
      : [];
    rmSync(log, { force: true });
    return names.sort();
  };

  mkdirSync(lfs, { recursive: true });
  writeFileSync(script, FILTER);
  for (const mode of ['clean', 'smudge']) {
    git(
      repo,
      'config',
      `filter.lfs.${mode}`,
      `ELECTRON_RUN_AS_NODE=1 "${process.execPath}" "${script}" ${mode} %f`,
    );
  }
  git(repo, 'config', 'filter.lfs.required', 'true');
  writeFileSync(join(repo, '.gitattributes'), '*.bin filter=lfs -text\n');
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), content);
    put('objects', content);
  }
  chmodSync(join(repo, Object.keys(files)[0]!), 0o755);
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'lfs files');
  taken('clean');
  return {
    store: join(lfs, 'objects'),
    drop: (content, left) => {
      rmSync(objectIn('objects', content));
      if (left === 'on the server') {
        put('server', content);
      }
    },
    smudged: () => taken('smudge'),
    cleaned: () => taken('clean'),
  };
}
