import { containsRule, ruleKey } from '../../agents/utils/instruction-policy';
import type { KnowledgeHead } from '../../knowledge/knowledge.types';
import { nearDuplicate } from '../../memory/utils/memory-duplicates';
import type { Run } from '../../runs/entity/run.entity';
import { parseTeamSnapshot } from '../../teams/utils/team-snapshot';
import { teamTextFields } from '../../teams/utils/team-text-fields';

export function lessonPlacement(
  source: Pick<
    Run,
    'teamSnapshot' | 'projectInstructions' | 'customInstructions'
  >,
  documents: readonly KnowledgeHead[],
) {
  const snapshot = parseTeamSnapshot(source.teamSnapshot ?? null);
  const inputs = [
    { label: 'project instructions', text: source.projectInstructions ?? '' },
    { label: 'custom instructions', text: source.customInstructions ?? '' },
    ...(snapshot.state === 'readable'
      ? teamTextFields(snapshot.team).map((f) => ({
          label: 'the team or project overlay',
          text: f.text,
        }))
      : []),
  ];
  const lines = inputs.flatMap(({ label, text }) =>
    text
      .split('\n')
      .map(ruleKey)
      .filter(Boolean)
      .map((body) => ({ label, body })),
  );
  return (title: string, rule: string): string | undefined => {
    const existing = inputs.find((entry) => containsRule(entry.text, rule));
    if (existing) {
      return (
        'This rule is already in ' +
        existing.label +
        '. Check its audience before keeping a separate copy.'
      );
    }
    const related = documents.find(
      (doc) =>
        ruleKey(doc.title) === ruleKey(title) ||
        nearDuplicate(
          { title: doc.title, body: doc.whenToRead },
          { title, body: rule },
        ),
    );
    if (related) {
      return 'Possible overlap with a visible Knowledge document. Check its purpose before saving.';
    }
    const similar = lines.find((l) =>
      nearDuplicate({ title: '', body: l.body }, { title: '', body: rule }),
    );
    if (similar) {
      return (
        'Possible overlap with ' +
        similar.label +
        '. Compare conditions and exceptions before saving.'
      );
    }
    return undefined;
  };
}
