import {
  type ParsedLibraryProposal,
  readTeamProposal,
} from '../team-proposal-payload';

/**
 * `propose_team` card payloads — the `input` of the `approval_request` row —
 * in the member shape a team has today. Each diff is what the daemon's
 * `diffTeams` and `agentsThatRunAuto` produce between the saved team and the
 * proposed one. `renderer/__fixtures__/team-proposals.ts` holds the same four
 * cards as they were recorded while teams were node graphs.
 */

const CODER_ASKS = {
  'id': 'coder',
  'name': 'Coder',
  'agent': 'claude',
  'approval': 'ask',
};

const REVIEWER_ASKS = {
  'id': 'reviewer',
  'name': 'Reviewer',
  'agent': 'claude',
  'approval': 'ask',
};

const FIRST_MESSAGE_TO_CODER = [{ 'kind': 'first-message', 'member': 'coder' }];

export const RECORDED_NEW_PROPOSAL: unknown = {
  'mode': 'create',
  'autoAgents': ['Reviewer (reviewer)'],
  'summary':
    'The first message goes to a coder (asks before using tools), who hands the work to a reviewer (runs tools without asking).',
  'slug': 'review-pair',
  'team': {
    'name': 'Review Pair',
    'mode': 'lead',
    'members': [CODER_ASKS, { ...REVIEWER_ASKS, 'approval': 'auto' }],
    'triggers': FIRST_MESSAGE_TO_CODER,
    'instructionBlocks': [],
  },
};

export const RECORDED_REPLACE_PROPOSAL: unknown = {
  'mode': 'replace',
  'autoAgents': [],
  'summary': "Set the reviewer's approval to ask.",
  'slug': 'review-pair',
  'replacesName': 'Review Pair',
  'diff': {
    'identical': false,
    'teamFields': [],
    'addedMembers': [],
    'removedMembers': [],
    'changedMembers': [
      {
        'id': 'reviewer',
        'fields': [
          {
            'field': 'approval',
            'before': '"auto"',
            'after': '"ask"',
          },
        ],
      },
    ],
    'addedBlocks': [],
    'removedBlocks': [],
    'changedBlocks': [],
    'addedStages': [],
    'removedStages': [],
    'changedStages': [],
  },
  'baseHash': 'ee8c95bacfb3ad04',
  'team': {
    'name': 'Review Pair',
    'mode': 'lead',
    'members': [CODER_ASKS, REVIEWER_ASKS],
    'triggers': FIRST_MESSAGE_TO_CODER,
    'instructionBlocks': [],
  },
};

export const PROPOSED_PICTURE_ID = `${'c'.repeat(64)}.jpg`;
const REVIEWER_PICTURED = {
  ...REVIEWER_ASKS,
  avatar: { kind: 'picture', value: PROPOSED_PICTURE_ID },
};

/** The reviewer's emoji replaced by a picture the agent sent as a file. */
export const PICTURE_PROPOSAL: unknown = {
  ...(RECORDED_REPLACE_PROPOSAL as object),
  summary: 'Give the reviewer the portrait you picked.',
  pictures: [{ memberId: 'reviewer', id: PROPOSED_PICTURE_ID }],
  diff: {
    ...(RECORDED_REPLACE_PROPOSAL as { diff: object }).diff,
    changedMembers: [
      {
        id: 'reviewer',
        fields: [
          {
            field: 'avatar',
            before: '{"kind":"emoji","value":"🌌"}',
            after: JSON.stringify(REVIEWER_PICTURED.avatar),
          },
        ],
      },
    ],
  },
  team: {
    ...(RECORDED_REPLACE_PROPOSAL as { team: object }).team,
    members: [CODER_ASKS, REVIEWER_PICTURED],
  },
};

/** A new team whose reviewer comes with a picture. */
export const NEW_PICTURED_PROPOSAL: unknown = {
  mode: 'create',
  autoAgents: [],
  slug: 'review-pair',
  pictures: [{ memberId: 'reviewer', id: PROPOSED_PICTURE_ID }],
  team: (PICTURE_PROPOSAL as { team: object }).team,
};

const WORK_PROFILE = {
  configDir: '/Users/me/work/claude',
  name: 'Work account',
};
const REVIEWER_PICTURED_ON_PROFILE = {
  ...REVIEWER_PICTURED,
  configDir: WORK_PROFILE.configDir,
};

/** The reviewer gets a picture and a CLI profile in one change. */
export const PICTURE_AND_PROFILE_PROPOSAL: unknown = {
  ...(PICTURE_PROPOSAL as object),
  summary: 'Give the reviewer the portrait you picked and your work account.',
  profiles: [WORK_PROFILE],
  diff: {
    ...(PICTURE_PROPOSAL as { diff: object }).diff,
    changedMembers: [
      {
        id: 'reviewer',
        fields: [
          {
            field: 'avatar',
            before: '{"kind":"emoji","value":"🌌"}',
            after: JSON.stringify(REVIEWER_PICTURED.avatar),
          },
          {
            field: 'configDir',
            before: '(unset)',
            after: JSON.stringify(WORK_PROFILE.configDir),
          },
        ],
      },
    ],
  },
  team: {
    ...(PICTURE_PROPOSAL as { team: object }).team,
    members: [CODER_ASKS, REVIEWER_PICTURED_ON_PROFILE],
  },
};

/** A new team whose reviewer comes with a picture and a CLI profile. */
export const NEW_PICTURED_ON_PROFILE_PROPOSAL: unknown = {
  ...(NEW_PICTURED_PROPOSAL as object),
  profiles: [WORK_PROFILE],
  team: (PICTURE_AND_PROFILE_PROPOSAL as { team: object }).team,
};

export const REPLACE_TO_AUTO_PROPOSAL: unknown = {
  'mode': 'replace',
  'autoAgents': ['Coder (coder)', 'Tester (tester) — pool member 2'],
  'summary':
    'Add a tester between the coder and the reviewer; the coder now runs without asking.',
  'reason':
    'The user asked for tests before review.\nThe coder waited on every edit, so it now runs unattended.',
  'slug': 'review-pair',
  'replacesName': 'Review Pair',
  'diff': {
    'identical': false,
    'teamFields': [
      {
        'field': 'description',
        'before': '"A coder and a reviewer."',
        'after': '"A coder, a tester and a reviewer."',
      },
    ],
    'addedMembers': ['tester'],
    'removedMembers': [],
    'changedMembers': [
      {
        'id': 'coder',
        'fields': [
          {
            'field': 'approval',
            'before': '"ask"',
            'after': '"auto"',
          },
          {
            'field': 'model',
            'before': '(unset)',
            'after': '"sonnet"',
          },
          {
            'field': 'effort',
            'before': '(unset)',
            'after': '"high"',
          },
          {
            'field': 'instructions',
            'before': '(unset)',
            'after':
              '"Implement the change the trigger describes, with tests."',
          },
        ],
      },
      {
        'id': 'reviewer',
        'fields': [
          {
            'field': 'approval',
            'before': '"auto"',
            'after': '"ask"',
          },
        ],
      },
    ],
    'addedBlocks': ['style'],
    'removedBlocks': [],
    'changedBlocks': [],
    'addedStages': [],
    'removedStages': [],
    'changedStages': [],
  },
  'baseHash': 'ee8c95bacfb3ad04',
  'team': {
    'name': 'Review Pair',
    'description': 'A coder, a tester and a reviewer.',
    'mode': 'lead',
    'members': [
      {
        ...CODER_ASKS,
        'model': 'sonnet',
        'effort': 'high',
        'approval': 'auto',
        'role': 'Writes the change',
        'instructions':
          'Implement the change the trigger describes, with tests.',
      },
      {
        'id': 'tester',
        'name': 'Tester',
        'agent': 'codex',
        'approval': 'acceptEdits',
        'role': 'Runs the suite',
        'instructions': 'Run the suite and report failures.',
        'pool': [
          {
            'agent': 'cursor-agent',
            'approval': 'auto',
          },
        ],
      },
      REVIEWER_ASKS,
    ],
    'triggers': FIRST_MESSAGE_TO_CODER,
    'instructionBlocks': [
      {
        'id': 'style',
        'title': 'Style',
        'text': 'Follow the repository conventions in AGENTS.md.',
        'audience': ['coder'],
      },
    ],
  },
};

export const STAGES_PROPOSAL: unknown = {
  'mode': 'replace',
  'autoAgents': [],
  'summary': 'Walk every run through plan, build and review.',
  'reason': 'The user asked for a review step after the build.',
  'slug': 'review-pair',
  'replacesName': 'Review Pair',
  'diff': {
    'identical': false,
    'teamFields': [],
    'addedMembers': [],
    'removedMembers': [],
    'changedMembers': [],
    'addedBlocks': [],
    'removedBlocks': [],
    'changedBlocks': [],
    'addedStages': ['review'],
    'removedStages': [
      {
        'id': 'ship',
        'fields': [
          { 'field': 'title', 'before': '"Ship"', 'after': '(unset)' },
          {
            'field': 'goal',
            'before': '"The change is merged."',
            'after': '(unset)',
          },
        ],
      },
    ],
    'changedStages': [
      {
        'id': 'build',
        'fields': [
          {
            'field': 'next',
            'before': '["ship"]',
            'after': '["review"]',
          },
        ],
      },
    ],
  },
  'baseHash': 'ee8c95bacfb3ad04',
  'team': {
    'name': 'Review Pair',
    'mode': 'lead',
    'members': [CODER_ASKS, REVIEWER_ASKS],
    'triggers': FIRST_MESSAGE_TO_CODER,
    'instructionBlocks': [],
    'stages': [
      {
        'id': 'plan',
        'title': 'Plan',
        'goal': 'The approach is agreed.',
        'next': ['build'],
      },
      {
        'id': 'build',
        'title': 'Build',
        'goal': 'The change is implemented with tests.',
        'responsible': ['coder'],
        'next': ['review'],
      },
      {
        'id': 'review',
        'title': 'Review',
        'goal': 'The reviewer approved the change.',
        'responsible': ['reviewer'],
      },
    ],
  },
};

const BILLING_OVERLAY_DIFF = [
  '--- billing/review-pair.overlay.yaml',
  '+++ billing/review-pair.overlay.yaml',
  '@@ -1,3 +1,5 @@',
  ' members:',
  '   reviewer:',
  '-    model: sonnet',
  '+    model: opus',
  '+    effort: high',
  ' ',
].join('\n');

export const BILLING_OVERLAY: unknown = {
  'projectId': 'p-billing',
  'projectName': 'Billing',
  'overlay': {
    'members': { 'reviewer': { 'model': 'opus', 'effort': 'high' } },
  },
  'baseHash': '9f2c41d07a1b3e55',
  'diffText': BILLING_OVERLAY_DIFF,
};

/** The recorded replacement with a change to one project's overlay beside it. */
export const REPLACE_WITH_OVERLAY_PROPOSAL: unknown = {
  ...(RECORDED_REPLACE_PROPOSAL as object),
  'overlay': BILLING_OVERLAY,
};

/** Only the overlay changes: the shared team is unchanged. */
export const OVERLAY_ONLY_PROPOSAL: unknown = {
  ...(RECORDED_REPLACE_PROPOSAL as object),
  'summary': "Run Billing's reviewer on opus.",
  'diff': {
    'identical': true,
    'teamFields': [],
    'addedMembers': [],
    'removedMembers': [],
    'changedMembers': [],
    'addedBlocks': [],
    'removedBlocks': [],
    'changedBlocks': [],
    'addedStages': [],
    'removedStages': [],
    'changedStages': [],
  },
  'overlay': BILLING_OVERLAY,
};

/** The Billing file's diff of the change below, `more` lines of the reviewer's after it. */
function statedDiff(more: readonly string[]): string {
  const reviewer = [
    ' members:',
    '   reviewer:',
    '+    extraInstructions: Check that every schema change comes with a migration in `db/migrations/`.',
    ...more,
  ];
  const block = [
    '+instructionBlocks:',
    '+  - id: repository',
    '+    title: How this repository works',
    '+    text: |-',
    '+      Checks, run from the root:',
    '+      - Tests: `pnpm test`; one file: `pnpm test src/invoices.spec.ts`',
    '+      - Types and lint: `pnpm check-types && pnpm lint`',
    '+      Types and lint after every change, all tests before a report.',
    '+',
    '+      Rules: read `AGENTS.md` and `CONTRIBUTING.md` before changing a file.',
    '+    audience: everyone',
  ];
  const lines = [
    ' changes:',
    ...[...reviewer, ...block].map((line) =>
      line === '+' ? line : `${line[0]}  ${line.slice(1)}`,
    ),
  ];
  const side = (sign: string): number =>
    lines.filter((line) => !line.startsWith(sign)).length;
  return [
    '--- a/review-pair-billing.team.yaml',
    '+++ b/review-pair-billing.team.yaml',
    `@@ -1,${side('+')} +1,${side('-')} @@`,
    ...lines,
  ].join('\n');
}

/** The same card with the change stated: a new block, and what one agent is told. */
export const OVERLAY_VIEW_PROPOSAL: unknown = {
  ...(OVERLAY_ONLY_PROPOSAL as object),
  'summary': 'Add how Billing runs its checks and where its rules are.',
  'reason':
    'AGENTS.md names pnpm test; CONTRIBUTING.md asks for a migration with every schema change.',
  'overlay': {
    ...(BILLING_OVERLAY as object),
    'view': {
      'team': {
        ...(RECORDED_REPLACE_PROPOSAL as { team: object }).team,
        'instructionBlocks': [
          {
            'id': 'project:p-billing:repository',
            'title': 'How this repository works',
            'text':
              'Checks, run from the root:\n- Tests: `pnpm test`; one file: `pnpm test src/invoices.spec.ts`\n- Types and lint: `pnpm check-types && pnpm lint`\nTypes and lint after every change, all tests before a report.\n\nRules: read `AGENTS.md` and `CONTRIBUTING.md` before changing a file.',
            'audience': 'everyone',
          },
        ],
      },
      'diff': {
        ...(OVERLAY_ONLY_PROPOSAL as { diff: object }).diff,
        'identical': false,
        'changedMembers': [
          {
            'id': 'reviewer',
            'fields': [
              {
                'field': 'instructions',
                'before': '(unset)',
                'after':
                  '"Check that every schema change comes with a migration in `db/migrations/`."',
              },
            ],
          },
        ],
        'addedBlocks': ['project:p-billing:repository'],
      },
    },
    'diffText': statedDiff([]),
  },
};

const STATED_OVERLAY = (
  OVERLAY_VIEW_PROPOSAL as { overlay: { view: object } & object }
).overlay;

/** The same, beside a backup's compaction share no change states. */
export const OVERLAY_PARTLY_STATED_PROPOSAL: unknown = {
  ...(OVERLAY_VIEW_PROPOSAL as object),
  'overlay': {
    ...STATED_OVERLAY,
    'diffText': statedDiff([
      '     pool:',
      '       - agent: codex',
      '-        autoCompactPercent: 75',
      '+        autoCompactPercent: 90',
    ]),
  },
};

const BILLING_INSTRUCTIONS_DIFF = [
  '@@ -1,3 +1,7 @@',
  ' ## Repo',
  ' ',
  ' Use pnpm.',
  '+',
  '+## Visuals',
  '+',
  '+Attach before/after screenshots to every pull request.',
].join('\n');

/** A replacement that moves a rule out of the team into one project's instructions, on the same card. */
export const MOVE_TO_PROJECT_PROPOSAL: unknown = {
  ...(RECORDED_REPLACE_PROPOSAL as object),
  'summary': 'Visuals move to Billing',
  'project': {
    'projectId': 'p-billing',
    'projectName': 'Billing',
    'blocks': [
      { 'id': 'repo', 'title': 'Repo', 'text': 'Use pnpm.' },
      {
        'id': 'visuals',
        'title': 'Visuals',
        'text': 'Attach before/after screenshots to every pull request.',
      },
    ],
    'baseRevision': 2,
    'diffText': BILLING_INSTRUCTIONS_DIFF,
  },
};

/**
 * `run_team` card payloads: the `input` of the approval_request row in the
 * shape the daemon writes (`RunStartProposalSchema` / `RunChangeProposalSchema`).
 * The team is the one the run would have, its lead this chat's own agent.
 */
const CHAT_LEAD = {
  memberId: 'agent',
  name: 'Chat agent',
  role: 'Coordinates the team',
  agent: 'claude',
  model: null,
  approval: 'ask',
};

export const RUN_START_PROPOSAL: unknown = {
  'mode': 'run-start',
  'asked': true,
  'words': null,
  'leavesPlan': false,
  'autoAgents': ['Reviewer'],
  'summary':
    'A coder writes the parser change; a reviewer checks it without asking.',
  'reason': 'The change is split across two agents with separate jobs.',
  'slug': '',
  'team': {
    'name': 'Chat team',
    'mode': 'lead',
    'members': [CODER_ASKS, { ...REVIEWER_ASKS, 'approval': 'auto' }],
    'triggers': FIRST_MESSAGE_TO_CODER,
    'instructionBlocks': [],
  },
  'plan': [
    'Coder changes the parser and the card',
    'Reviewer reads the diff and runs the specs',
    'This chat merges the two results',
  ],
  'lead': CHAT_LEAD,
  'members': [
    {
      'member': {
        'memberId': 'coder',
        'name': 'Coder',
        'role': 'Writes the change',
        'agent': 'claude',
        'model': 'sonnet',
        'approval': 'ask',
      },
      'title': 'Change the parser and the card',
      'task':
        'Change the parser and the card so a proposal reads whether the user asked for it.',
      'agentId': null,
      'otherAccount': false,
    },
    {
      'member': {
        'memberId': 'reviewer',
        'name': 'Reviewer',
        'role': 'Reads the diff',
        'agent': 'codex',
        'model': null,
        'profile': 'Manifest lab',
        'approval': 'auto',
      },
      'title': 'Read the diff and run the specs',
      'task': 'Read the diff and run the specs of every file it touches.',
      'agentId': null,
      'otherAccount': true,
    },
  ],
};

const START_TASKS = [
  ['tax-rules', 'Make EU promo codes apply after VAT'],
  ['promo-tests', 'Cover promo codes in the checkout specs'],
  ['copy-review', 'Review the words of the checkout page'],
] as const;

/** A start card for `count` agents, asked for by the user or suggested by the chat. */
export function runStartOf({
  asked,
  count,
  leavesPlan = false,
}: {
  asked: boolean;
  count: number;
  leavesPlan?: boolean;
}): unknown {
  const members = Array.from({ length: count }, (_, at) => {
    const [name, title] = START_TASKS[at % START_TASKS.length]!;
    const id = at < START_TASKS.length ? name : `${name}-${at + 1}`;
    return {
      member: {
        memberId: id,
        name:
          at === 3
            ? 'tax-rules-for-every-country-in-the-european-union-and-uk'
            : id,
        role: at === 0 ? 'Knows the VAT rules' : '',
        agent: at % 2 === 0 ? 'codex' : 'claude',
        model: at % 2 === 0 ? 'gpt-5.5' : null,
        profile: at === 1 && count > 2 ? 'Work' : null,
        approval: 'ask',
      },
      title,
      task: `${title}. Read the current code first, change only what the task names, and run the specs you touched.`,
      agentId: null,
      otherAccount: at === 1 && count > 2,
    };
  });
  return {
    ...(RUN_START_PROPOSAL as object),
    asked,
    leavesPlan,
    reason:
      'Checkout and its tests can go on at the same time: they touch different files.',
    plan: asked ? ['Split the files', 'Merge both results'] : [],
    members,
  };
}

const COACH_INSTRUCTIONS_BEFORE =
  'Keep the coder to the parser and the card; leave the store alone.';
const COACH_INSTRUCTIONS_AFTER =
  'Keep the coder to the parser, the card and their specs; leave the store alone and ask before touching the daemon.';

export const RUN_CHANGE_PROPOSAL: unknown = {
  'mode': 'run-change',
  'autoAgents': ['Tester'],
  'summary': 'Adds a tester, retires the reviewer and widens the coder.',
  'reason': 'The specs need a runner before the change ships.',
  'slug': 'chat-team',
  'baseHash': 'a1b2c3',
  'team': {
    'name': 'Chat team',
    'mode': 'lead',
    'members': [CODER_ASKS],
    'triggers': FIRST_MESSAGE_TO_CODER,
    'instructionBlocks': [],
  },
  'changes': [
    {
      'op': 'add',
      'member': {
        'memberId': 'tester',
        'name': 'Tester',
        'role': 'Runs the checks',
        'agent': 'claude',
        'model': null,
        'approval': 'auto',
      },
      'task': 'Run the test suite after each change',
    },
    { 'op': 'remove', 'memberId': 'reviewer', 'name': 'Reviewer' },
    {
      'op': 'update',
      'memberId': 'coder',
      'name': 'Coder',
      'fields': [
        {
          'field': 'role',
          'before': 'Writes the change',
          'after': 'Writes the change and its tests',
        },
        {
          'field': 'instructions',
          'before': COACH_INSTRUCTIONS_BEFORE,
          'after': COACH_INSTRUCTIONS_AFTER,
        },
      ],
      'task': null,
    },
  ],
};

const BIG_INTAKE = {
  'id': 'intake',
  'name': 'Intake',
  'agent': 'claude',
  'approval': 'ask',
  'role': 'Takes the first message',
};

const BIG_MIRA = {
  'id': 'mira',
  'name': 'Mira',
  'agent': 'claude',
  'model': 'opus',
  'effort': 'high',
  'approval': 'acceptEdits',
  'role': 'Plans the work',
  'character': 'Careful and brief; asks for the failing test first.',
  'instructions':
    'MIRA-PRIVATE: plan in three lines and never widen the scope.',
  'pool': [
    { 'agent': 'codex', 'model': 'gpt-5', 'approval': 'auto' },
    { 'agent': 'cursor-agent', 'approval': 'acceptEdits' },
  ],
};

const BIG_FIXER = {
  'id': 'fixer',
  'name': 'Fixer',
  'agent': 'claude',
  'model': 'sonnet',
  'effort': 'high',
  'approval': 'auto',
  'role': 'Makes the change',
  'instructions': 'FIXER-PRIVATE: keep the diff to the files the bug names.',
};

const BIG_DOCS = {
  'id': 'docwriter',
  'name': 'Docs',
  'agent': 'codex',
  'approval': 'ask',
  'role': 'Writes the docs',
};

const BIG_VERIFIER = {
  'id': 'verifier',
  'name': 'Verifier',
  'agent': 'claude',
  'approval': 'acceptEdits',
  'role': 'Runs the checks',
};

const BIG_REVIEWER = {
  'id': 'reviewer',
  'name': 'Reviewer',
  'agent': 'claude',
  'approval': 'ask',
  'role': 'Reads the diff',
};

const BIG_RELEASE = {
  'id': 'release',
  'name': 'Release captain of the nightly train',
  'agent': 'claude',
  'approval': 'ask',
  'role': 'Cuts the release',
  'character': 'Keeps the train on time.',
};

const BIG_SCRIBE = {
  'id': 'scribe',
  'name': 'Scribe',
  'agent': 'claude',
  'approval': 'ask',
  'role': 'Writes the release notes',
};

const BIG_STAGES = [
  {
    'id': 'intake',
    'title': 'Intake',
    'goal': 'The request is understood.',
    'responsible': ['intake'],
    'next': ['triage'],
  },
  {
    'id': 'triage',
    'title': 'Triage',
    'goal': 'The change is sized.',
    'responsible': ['intake'],
    'next': ['fix', 'docs'],
  },
  {
    'id': 'fix',
    'title': 'Fix',
    'goal': 'The fix is written with tests.',
    'responsible': ['fixer'],
    'next': ['verify'],
    'howToWork': 'Write the failing test first.\nThen the fix.',
  },
  {
    'id': 'docs',
    'title': 'Docs',
    'goal': 'The docs match the change.',
    'responsible': ['docwriter'],
    'next': ['verify'],
  },
  {
    'id': 'verify',
    'title': 'Verify',
    'goal': 'The checks pass.',
    'responsible': ['verifier'],
    'next': ['review'],
  },
  {
    'id': 'review',
    'title': 'Review',
    'goal': 'The reviewer approved it.',
    'responsible': ['reviewer'],
    'next': ['approve'],
  },
  {
    'id': 'approve',
    'title': 'Approve',
    'goal': 'The release is approved to ship.',
    'responsible': ['release'],
    'next': ['ship'],
  },
  {
    'id': 'ship',
    'title': 'Ship',
    'goal': 'The change is merged.',
    'responsible': ['release', 'scribe'],
    'next': ['notify'],
  },
  {
    'id': 'notify',
    'title': 'Notify',
    'goal': 'The team is told.',
    'responsible': ['scribe'],
  },
];

const BIG_BLOCKS = [
  {
    'id': 'rules',
    'title': 'Repository rules',
    'text': 'Use pnpm and keep the diff small.',
    'audience': 'everyone',
  },
  {
    'id': 'fix-notes',
    'title': 'Fix notes',
    'text': 'Write the failing test first.',
    'audience': ['fixer', 'docwriter'],
  },
];

const BIG_MEMBERS = [
  BIG_INTAKE,
  BIG_MIRA,
  BIG_FIXER,
  BIG_DOCS,
  BIG_VERIFIER,
  BIG_REVIEWER,
  BIG_RELEASE,
  BIG_SCRIBE,
];

/** A new team of eight agents, nine stages with a fork that re-joins, and blocks for everyone and for two. */
export const BIG_TEAM_PROPOSAL: unknown = {
  'mode': 'create',
  'autoAgents': ['Fixer (fixer)'],
  'summary':
    'Takes a change from the first message to the release notes, with fixes and docs in parallel.',
  'slug': 'release-train',
  'team': {
    'name': 'Release train',
    'description':
      'Takes a change from the first message to the release notes.',
    'mode': 'lead',
    'members': BIG_MEMBERS,
    'triggers': [{ 'kind': 'first-message', 'member': 'intake' }],
    'instructionBlocks': BIG_BLOCKS,
    'stages': BIG_STAGES,
  },
};

const BIG_CHANGE_MEMBERS = [
  BIG_INTAKE,
  BIG_MIRA,
  BIG_FIXER,
  BIG_DOCS,
  BIG_VERIFIER,
  BIG_REVIEWER,
  {
    ...BIG_RELEASE,
    'mcpDisabled': ['github'],
    'modelParameters': { 'reasoning': 'high' },
    'configDir': '/Users/me/work/claude',
  },
  { ...BIG_SCRIBE, 'approval': 'auto' },
];

/** A replacement of the eight-agent team: members changed past the sixth row, one removed, the stage order changed, one approval made automatic. */
export const BIG_TEAM_CHANGE: unknown = {
  'mode': 'replace',
  'profiles': [
    { 'configDir': '/Users/me/work/claude', 'name': 'Work account' },
  ],
  'autoAgents': ['Scribe (scribe)'],
  'summary':
    'Retires the legacy bot and gate, and lets the scribe run without asking.',
  'reason': 'The release notes need no approval any more.',
  'slug': 'release-train',
  'replacesName': 'Release train',
  'diff': {
    'identical': false,
    'teamFields': [
      {
        'field': 'stages',
        'before':
          '["intake","triage","fix","docs","verify","review","approve","ship","notify"]',
        'after':
          '["intake","triage","docs","fix","verify","review","approve","ship","notify"]',
      },
    ],
    'addedMembers': [],
    'removedMembers': [
      {
        'id': 'legacy-bot',
        'fields': [
          { 'field': 'name', 'before': '"Legacy bot"', 'after': '(unset)' },
          {
            'field': 'role',
            'before': '"Triages old issues"',
            'after': '(unset)',
          },
          { 'field': 'agent', 'before': '"claude"', 'after': '(unset)' },
          { 'field': 'model', 'before': '"haiku"', 'after': '(unset)' },
          { 'field': 'approval', 'before': '"auto"', 'after': '(unset)' },
        ],
      },
    ],
    'changedMembers': [
      {
        'id': 'release',
        'fields': [
          { 'field': 'mcpDisabled', 'before': '[]', 'after': '["github"]' },
          {
            'field': 'modelParameters',
            'before': '(unset)',
            'after': '{"reasoning":"high"}',
          },
          {
            'field': 'configDir',
            'before': '(unset)',
            'after': '"/Users/me/work/claude"',
          },
        ],
      },
      {
        'id': 'scribe',
        'fields': [
          { 'field': 'approval', 'before': '"ask"', 'after': '"auto"' },
        ],
      },
    ],
    'addedBlocks': [],
    'removedBlocks': [
      {
        'id': 'old-note',
        'fields': [
          { 'field': 'title', 'before': '"Old note"', 'after': '(unset)' },
          {
            'field': 'text',
            'before': '"Retired in the last release."',
            'after': '(unset)',
          },
          {
            'field': 'audience',
            'before': '["scribe","legacy-bot"]',
            'after': '(unset)',
          },
        ],
      },
    ],
    'changedBlocks': [],
    'addedStages': [],
    'removedStages': [
      {
        'id': 'legacy-gate',
        'fields': [
          { 'field': 'title', 'before': '"Legacy gate"', 'after': '(unset)' },
          {
            'field': 'goal',
            'before': '"Manual sign-off by the owner."',
            'after': '(unset)',
          },
        ],
      },
    ],
    'changedStages': [
      {
        'id': 'review',
        'fields': [
          {
            'field': 'goal',
            'before': '"The reviewer approved it."',
            'after': '"The reviewer approved it and the tests."',
          },
        ],
      },
      {
        'id': 'approve',
        'fields': [
          {
            'field': 'next',
            'before': '["ship"]',
            'after': '["ship","notify"]',
          },
        ],
      },
    ],
  },
  'baseHash': 'c0ffee12',
  'team': {
    'name': 'Release train',
    'description':
      'Takes a change from the first message to the release notes.',
    'mode': 'lead',
    'members': BIG_CHANGE_MEMBERS,
    'triggers': [{ 'kind': 'first-message', 'member': 'intake' }],
    'instructionBlocks': BIG_BLOCKS,
    'stages': [
      BIG_STAGES[0],
      BIG_STAGES[1],
      BIG_STAGES[3],
      BIG_STAGES[2],
      BIG_STAGES[4],
      { ...BIG_STAGES[5], 'goal': 'The reviewer approved it and the tests.' },
      { ...BIG_STAGES[6], 'next': ['ship', 'notify'] },
      BIG_STAGES[7],
      BIG_STAGES[8],
    ],
  },
};

/** A library card's parsed proposal, for stories and checks that read one as the card does. */
export function parsedLibraryOf(input: unknown): ParsedLibraryProposal {
  const proposal = readTeamProposal(input);
  if (
    proposal === null ||
    (proposal.mode !== 'create' && proposal.mode !== 'replace')
  ) {
    throw new Error('expected a library proposal');
  }
  return proposal;
}
