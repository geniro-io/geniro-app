import type { AnalysedTeamRef } from '../../agents/chat.types';
import type { Team } from '../teams.types';
import {
  repeatsIn,
  type TeamTextField,
  teamTextFields,
} from './team-text-fields';

const ROOT_PATH =
  /(?:^|[\s"'\x60])(?:\/(?:Users|home)\/[^/\s]+\/|[A-Za-z]:\\Users\\)/u;

export function instructionAudit(
  team: Team | null,
  input: AnalysedTeamRef['instructions'],
) {
  const fields = team ? teamTextFields(team) : [];
  const readers = team?.members.map((m) => m.id) ?? ['chat'];
  const extra: TeamTextField[] = [];
  for (const name of [
    'projectInstructions',
    'customInstructions',
    'memoryIndex',
    'knowledgeIndex',
  ] as const) {
    const source = input?.[name];
    if (!source) {
      continue;
    }
    const text = name.endsWith('Index')
      ? source
          .split('\n')
          .flatMap((line) => {
            if (name === 'memoryIndex') {
              const title =
                /^- m\d+ \[[^\]]+\] (.+) \((?:team|project|global)(?:, used [^)]*)?\)$/u.exec(
                  line,
                )?.[1];
              return title ? [title] : [];
            }
            const at = line.indexOf(' — ');
            return at < 0
              ? []
              : [line.slice(at + 3).split('. When: ')[0] ?? ''];
          })
          .join('\n')
      : source;
    if (text) {
      extra.push({ path: name, title: name, text, kind: 'block', readers });
    }
  }
  const all = [...fields, ...extra];
  const scopes = new Map(
    all.map((f) => [
      f.path,
      extra.includes(f)
        ? f.path
        : f.path.startsWith('instructionBlocks/project:')
          ? 'overlay'
          : 'team',
    ]),
  );
  const repeated = repeatsIn(all);
  const cross = repeated.filter(
    (repeat) => new Set(repeat.paths.map((path) => scopes.get(path))).size > 1,
  );
  const candidates = fields.filter(
    (f) => scopes.get(f.path) === 'team' && ROOT_PATH.test(f.text),
  );
  return {
    repeatGroups: repeated.length,
    crossSourceRepeats: cross.length,
    examples: cross.slice(0, 5).map((row) => ({
      chars: row.chars,
      paths: [...new Set(row.paths)].slice(0, 4).map((p) => p.slice(0, 150)),
    })),
    checkScope: candidates.slice(0, 5).map((f) => f.path.slice(0, 150)),
  };
}
