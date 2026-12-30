import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IDENTITY = [
  '-c',
  'user.name=Stand Fixture',
  '-c',
  'user.email=stand-fixture@example.invalid',
  '-c',
  'commit.gpgsign=false',
  '-c',
  'core.hooksPath=/dev/null',
];

const README_FIRST =
  '# Atlas\n\nA small service that keeps the sidebar honest.\n';
const README_EDITED = `${README_FIRST}\n## Notes\n\nThe width is clamped between 200 and 400 pixels.\n`;
const SIDEBAR_FIRST =
  'export const SIDEBAR_WIDTH = 240;\n\nexport function clampWidth(width: number): number {\n  return Math.min(width, 400);\n}\n';
const SIDEBAR_CLAMPED =
  'export const SIDEBAR_WIDTH = 240;\n\nexport function clampWidth(width: number): number {\n  return Math.max(200, Math.min(width, 400));\n}\n';
const SIDEBAR_TEST =
  "import { expect, it } from 'vitest';\n\nimport { clampWidth } from './sidebar';\n\nit('keeps the sidebar between 200 and 400 pixels', () => {\n  expect(clampWidth(120)).toBe(200);\n  expect(clampWidth(999)).toBe(400);\n});\n";
const NOTES = 'Check the clamp at both ends before the review.\n';

export function git(dir: string, args: readonly string[]): string {
  return execFileSync('git', [...IDENTITY, ...args], {
    cwd: dir,
    encoding: 'utf8',
  }).trim();
}

/** A git folder with one commit, so cards on its board get worktrees of their own. */
export function writeProjectRepo(dir: string, readme: string): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  writeFileSync(join(dir, 'README.md'), readme);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'chore: start the project']);
}

/**
 * A git folder a chat opened on, with work done since: the commit the chat
 * started on, then a second commit and uncommitted edits. Returns the start.
 */
export function writeChangesRepo(dir: string): string {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q']);
  writeFileSync(join(dir, 'README.md'), README_FIRST);
  writeFileSync(join(dir, 'sidebar.ts'), SIDEBAR_FIRST);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'chore: start the sidebar module']);
  const startSha = git(dir, ['rev-parse', 'HEAD']);
  writeFileSync(join(dir, 'sidebar.ts'), SIDEBAR_CLAMPED);
  writeFileSync(join(dir, 'sidebar.test.ts'), SIDEBAR_TEST);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'feat: clamp the sidebar width']);
  writeFileSync(join(dir, 'README.md'), README_EDITED);
  writeFileSync(join(dir, 'notes.md'), NOTES);
  return startSha;
}
