/** The input of a `knowledge_manage` card that archives one document. */
export const KNOWLEDGE_ARCHIVE_INPUT = {
  resource: 'knowledge',
  action: 'change',
  name: 'old-release-steps',
  summary: 'Archive old-release-steps in project Atlas',
  primary: 'Archive',
  knowledge: {
    step: 'archive',
    documents: [
      {
        id: 'doc-1',
        title: 'Checkout: old release steps',
        place: 'Project Atlas',
        bytes: 4300,
        lastReadAt: null,
        archived: false,
      },
    ],
    routes: [],
    reason: 'The release checklist says the same and is newer.',
    replacedBy: { kind: 'path', path: 'docs/RELEASE.md' },
    lost: 'Nothing: the text was carried over.',
    checks: [
      {
        label: 'Mentioned in',
        items: [
          {
            text: 'Project Atlas’s instructions. They will stop finding it',
            warn: true,
          },
        ],
        unseen:
          'Not checked: project files, memory notes, board cards, saved and scheduled prompts, Manager instructions, open chats',
      },
    ],
    after: 'Agents stop finding it. You can restore it in Knowledge.',
  },
} as const;
