// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_SETTINGS } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonApis } from '../daemon-api';
import { RunMemberChip } from './run-member-chip';
import type {
  MemberCliSettings,
  MemberSettingsOffer,
  RunMemberSettingsTarget,
} from './run-member-settings';
import type { WhoChip } from './who-chip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type WhoChipProps = React.ComponentProps<typeof WhoChip>;
const shown = vi.hoisted(() => ({ props: null as WhoChipProps | null }));

vi.mock('./who-chip', () => ({
  WhoChip: (props: WhoChipProps) => {
    shown.props = props;
    return <button type="button" data-slot="who-chip" />;
  },
}));

const openRoot = mountRoots();

const LEAD: RunMemberSettingsTarget = {
  id: 'lead',
  name: 'Manager',
  settings: {
    agent: 'claude',
    model: 'opus',
    effort: 'high',
    configDir: '/private/var/profiles/work',
  },
  profileName: 'Work',
  next: null,
  slot: null,
};

function offerOf(over: Partial<MemberSettingsOffer> = {}): MemberSettingsOffer {
  return {
    targetOf: (id) => (id === LEAD.id ? LEAD : null),
    apply: vi.fn(async () => true),
    agentsApi: null as unknown as DaemonApis['agents'],
    cliDetections: null,
    configDirReasonFor: () => null,
    rows: { settingsChanges: new Map(), failures: new Map() },
    resetWakes: [],
    ...over,
  };
}

beforeEach(() => {
  shown.props = null;
  window.geniro = createPreloadStub({
    getSettings: () =>
      Promise.resolve({
        ...DEFAULT_SETTINGS,
        configProfiles: [
          {
            id: 'work',
            agent: 'claude',
            name: 'Work',
            dir: '/var/profiles/work',
            color: 'blue',
          },
        ],
      }),
  });
});

async function render(
  offer: MemberSettingsOffer,
  memberId = LEAD.id,
): Promise<HTMLElement> {
  const { root, container } = openRoot();
  await act(async () => {
    root.render(<RunMemberChip memberId={memberId} offer={offer} />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return container;
}

function props(): WhoChipProps {
  expect(shown.props).not.toBeNull();
  return shown.props!;
}

describe('RunMemberChip', () => {
  it('draws the member in the composer’s own chip: its name, CLI, model, effort and the profile its card names', async () => {
    await render(offerOf());

    expect(props().who).toBe('Manager');
    expect(props().target).toBe('claude');
    expect(props().onTargetChange).toBeTypeOf('function');
    expect(props().settings?.model).toBe('opus');
    expect(props().settings?.effort).toBe('high');
    expect(props().settings?.configDir).toBe('/var/profiles/work');
    expect(props().settings?.nextTurnOnly).toBe(true);
  });

  it('keeps the settings it runs on and names the pool member it moves to at its next turn', async () => {
    const moving: RunMemberSettingsTarget = {
      ...LEAD,
      next: {
        settings: {
          agent: 'claude',
          model: 'sonnet',
          effort: 'low',
          configDir: '/private/var/profiles/personal',
        },
        profileName: 'Personal',
      },
    };
    await render(offerOf({ targetOf: () => moving }));

    expect(props().settings?.model).toBe('opus');
    expect(props().note).toBe('Next turn: Personal · sonnet · low');
  });

  it('names the pool slot it runs on when no switch is pending, so the line is always there', async () => {
    await render(
      offerOf({ targetOf: () => ({ ...LEAD, slot: { member: 2, size: 3 } }) }),
    );

    expect(props().note).toBe('Pool slot 2 of 3');
  });

  it('draws no line for a member with no pool', async () => {
    await render(offerOf());

    expect(props().note).toBeUndefined();
  });

  it('applies a model picked in the popover for this run at once, with the member’s other settings', async () => {
    const offer = offerOf();
    await render(offer);

    await act(async () => {
      props().settings!.onModelChange('sonnet');
    });

    expect(offer.apply).toHaveBeenCalledWith('lead', {
      agent: 'claude',
      model: 'sonnet',
      effort: null,
      configDir: '/var/profiles/work',
    } satisfies MemberCliSettings);
    expect(props().settings?.model).toBe('sonnet');
  });

  it('moves the member to another CLI on its defaults when another agent is picked', async () => {
    const offer = offerOf();
    await render(offer);

    await act(async () => {
      props().onTargetChange!('codex');
    });

    expect(offer.apply).toHaveBeenCalledWith('lead', {
      agent: 'codex',
      model: null,
      effort: null,
      configDir: null,
    });
  });

  it('applies another profile picked in the popover, keeping the model as a chat’s own chip does', async () => {
    const offer = offerOf();
    await render(offer);

    await act(async () => {
      props().settings!.onConfigDirChange!(null);
    });

    expect(offer.apply).toHaveBeenCalledWith('lead', {
      agent: 'claude',
      model: 'opus',
      effort: 'high',
      configDir: null,
    });
  });

  it('sends nothing for a pick that changes nothing', async () => {
    const offer = offerOf();
    await render(offer);

    await act(async () => {
      props().settings!.onEffortChange('high');
    });

    expect(offer.apply).not.toHaveBeenCalled();
  });

  it('shows the member’s own settings again when the daemon refuses the change', async () => {
    const offer = offerOf({ apply: vi.fn(async () => false) });
    await render(offer);

    await act(async () => {
      props().settings!.onEffortChange('low');
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(props().settings?.effort).toBe('high');
  });

  it('draws nothing for a member the run no longer has', async () => {
    const el = await render(offerOf(), 'gone');

    expect(el.querySelector('[data-slot="who-chip"]')).toBeNull();
  });
});
