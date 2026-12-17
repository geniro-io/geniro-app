import { resolve } from 'node:path';

import {
  checkChangelog,
  foldChangelog,
  releaseBody,
  renderUnreleasedChanges,
  unreleasedChanges,
} from './changelog.ts';

const root = resolve(import.meta.dirname, '..', '..', '..');
const command = process.argv[2];

if (command === 'fold') {
  const folded = foldChangelog(root);
  console.log(
    folded.length === 0
      ? 'No released fragments to fold.'
      : `Folded ${folded.length} fragment(s) into CHANGELOG.md:\n${folded.join('\n')}`,
  );
} else if (command === 'check') {
  const { releases, fragments, notes } = checkChangelog(root);
  console.log(
    `CHANGELOG.md: ${releases} releases; ${fragments} unreleased fragment(s); ${notes} release note(s). OK.`,
  );
} else if (command === 'changes') {
  console.log(renderUnreleasedChanges(unreleasedChanges(root)));
} else if (command === 'release-body' && process.argv[3] !== undefined) {
  process.stdout.write(releaseBody(root, process.argv[3]));
} else {
  console.error(
    'usage: node apps/ui/scripts/changelog-cli.ts <fold|check|changes|release-body <tag>>',
  );
  process.exit(1);
}
