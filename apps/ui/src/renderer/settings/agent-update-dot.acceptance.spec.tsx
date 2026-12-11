// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  CliDetection,
  CliKind,
  CliUpdateResult,
} from '../../shared/contracts';
import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { AgentIdentityContext } from '../agent-identity';
import { AgentConfigList } from '../components/agent-config-list';
import { createLiveValue } from '../components/live-value';
import { settingsWaitingCounts } from './settings-attention';
import { countCliUpdatesWaiting } from './use-cli-attention';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function det(
  kind: CliKind,
  overrides: Partial<CliDetection> = {},
): CliDetection {
  return {
    kind,
    found: true,
    path: `/bin/${kind}`,
    version: '1.0.0',
    loggedIn: null,
    update: {
      available: null,
      latestVersion: null,
      checkUnavailableReason: null,
    },
    ...overrides,
  };
}

const waiting: CliDetection['update'] = {
  available: true,
  latestVersion: null,
  checkUnavailableReason: null,
};
const current: CliDetection['update'] = {
  available: false,
  latestVersion: null,
  checkUnavailableReason: null,
};
const unasked: CliDetection['update'] = {
  available: null,
  latestVersion: null,
  checkUnavailableReason: null,
};

const failed: CliUpdateResult = {
  kind: 'codex',
  ok: false,
  previousVersion: '1.0.0',
  version: '1.0.0',
  output: 'permission denied',
  reason: 'permission denied',
};
const finished: CliUpdateResult = {
  kind: 'grok',
  ok: true,
  previousVersion: '1.0.0',
  version: '1.1.0',
  output: null,
  reason: null,
};

interface Scenario {
  name: string;
  detections: CliDetection[];
  updating: CliKind[];
  results: Partial<Record<CliKind, CliUpdateResult>>;
  /** The dots the rows must draw. */
  dots: number;
}

const scenarios: Scenario[] = [
  {
    name: 'an update waiting on a found CLI',
    detections: [
      det('cursor-agent', { update: waiting }),
      det('claude', { update: unasked }),
      det('codex', { update: current }),
      det('grok', { update: current }),
    ],
    updating: [],
    results: {},
    dots: 1,
  },
  {
    name: 'an update running now',
    detections: [det('claude', { update: waiting })],
    updating: ['claude'],
    results: {},
    dots: 0,
  },
  {
    name: 'a failed update whose check still says one waits',
    detections: [det('codex', { update: waiting })],
    updating: [],
    results: { codex: failed },
    dots: 1,
  },
  {
    name: 'an update that finished ok',
    detections: [det('grok', { update: waiting })],
    updating: [],
    results: { grok: finished },
    dots: 0,
  },
  {
    name: 'every CLI up to date or never asked',
    detections: [
      det('claude', { update: unasked }),
      det('cursor-agent', { update: current }),
      det('codex', { update: current }),
      det('grok', { update: current }),
    ],
    updating: [],
    results: {},
    dots: 0,
  },
  {
    name: 'a signed-out CLI with an update waiting',
    detections: [det('grok', { loggedIn: false, update: waiting })],
    updating: [],
    results: {},
    dots: 1,
  },
  {
    name: 'a CLI not installed whose check says an update waits',
    detections: [
      det('cursor-agent', {
        found: false,
        path: null,
        version: null,
        update: waiting,
      }),
    ],
    updating: [],
    results: {},
    dots: 0,
  },
  {
    name: 'three rows updating and one ready, as on the reported screen',
    detections: [
      det('claude', { update: unasked }),
      det('cursor-agent', { update: waiting }),
      det('codex', { update: waiting }),
      det('grok', { update: current }),
    ],
    updating: ['claude', 'cursor-agent', 'codex'],
    results: {},
    dots: 0,
  },
];

describe('the Settings update count and the rows’ dots', () => {
  it.each(scenarios)(
    'draws exactly the dots the update count takes: $name',
    (scenario) => {
      const updating = new Set<CliKind>(scenario.updating);
      const el = render(
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <AgentConfigList
            clis={scenario.detections}
            open={{}}
            onToggle={vi.fn()}
            binaryPaths={createLiveValue({})}
            onBinaryPathChange={vi.fn()}
            onBrowse={vi.fn()}
            onUpdate={vi.fn()}
            updating={updating}
            updateResults={scenario.results}
          />
        </AgentIdentityContext.Provider>,
      );

      const dots = el.querySelectorAll(
        '[aria-label="Update available"]',
      ).length;
      const badge = settingsWaitingCounts({
        cliUpdatesAvailable: countCliUpdatesWaiting(scenario.detections, {
          updating,
          results: scenario.results,
        }),
        cliSignInsNeeded: 0,
        memoryWaiting: 0,
      });
      expect(dots).toBe(scenario.dots);
      expect(dots).toBe(badge.agents);
    },
  );
});
