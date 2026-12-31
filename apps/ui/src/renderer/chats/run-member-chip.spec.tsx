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
  autoCompactPercent: null,
  next: null,
  slot: null,
};

function offerOf(over: Partial<MemberSettingsOffer> = {}): MemberSettingsOffer {
  return {
    targetOf: (id) => (id === LEAD.id ? LEAD : null),
    runId: 'w1',
    apply: vi.fn(async () => true),
    applyAutoCompact: vi.fn(async () => true),
    failureOf: () => null,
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
  it('names a member by its name, and a chat’s own agent by its app as before it called others', async () => {
    await render(offerOf());
    expect(props().who).toBe(LEAD.name);

    const { root } = openRoot();
    await act(async () => {
      root.render(
        <RunMemberChip memberId={LEAD.id} offer={offerOf()} named={false} />,
      );
    });
    expect(props().who).toBeUndefined();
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

  it('shows the member’s threshold and applies a pick with its own call, leaving its other settings alone', async () => {
    const offer = offerOf({
      targetOf: () => ({ ...LEAD, autoCompactPercent: 80 }),
    });
    await render(offer);
    expect(props().settings?.autoCompactPercent).toBe(80);

    await act(async () => {
      props().settings!.onAutoCompactChange!(60);
    });

    expect(offer.applyAutoCompact).toHaveBeenCalledWith('lead', 60);
    expect(offer.apply).not.toHaveBeenCalled();
    expect(props().settings?.autoCompactPercent).toBe(60);
  });

  it('sends the threshold already shown, which another pool slot may not hold', async () => {
    const offer = offerOf();
    await render(offer);
    expect(props().settings?.autoCompactPercent).toBeNull();

    await act(async () => {
      props().settings!.onAutoCompactChange!(null);
    });

    expect(offer.applyAutoCompact).toHaveBeenCalledExactlyOnceWith(
      'lead',
      null,
    );
  });

  it('holds back a repeated threshold only while its request is unanswered', async () => {
    let answer: (ok: boolean) => void = () => undefined;
    const offer = offerOf({
      applyAutoCompact: vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    await render(offer);
    const pickOff = async (): Promise<void> =>
      act(async () => {
        props().settings!.onAutoCompactChange!(null);
      });

    await pickOff();
    await pickOff();
    expect(offer.applyAutoCompact).toHaveBeenCalledTimes(1);

    await act(async () => answer(true));
    await pickOff();
    expect(offer.applyAutoCompact).toHaveBeenCalledTimes(2);
  });

  it('starts every pick over in another thread with the same member, whatever the first thread still waits for', async () => {
    const refusals: (() => void)[] = [];
    const refuseLater = (): Promise<boolean> =>
      new Promise((resolve) => {
        refusals.push(() => resolve(false));
      });
    const first = offerOf({
      apply: vi.fn(refuseLater),
      applyAutoCompact: vi.fn(refuseLater),
    });
    const second = offerOf({ runId: 'w2' });
    const { root } = openRoot();
    const show = async (offer: MemberSettingsOffer): Promise<void> =>
      act(async () => {
        root.render(<RunMemberChip memberId={LEAD.id} offer={offer} />);
      });
    const pick = async (): Promise<void> => {
      await act(async () => {
        props().settings!.onModelChange('sonnet');
      });
      await act(async () => {
        props().settings!.onAutoCompactChange!(null);
      });
    };
    await show(first);
    await pick();

    await show(second);
    expect(props().settings?.model).toBe('opus');
    await pick();
    expect(second.apply).toHaveBeenCalledOnce();
    expect(second.applyAutoCompact).toHaveBeenCalledExactlyOnceWith(
      'lead',
      null,
    );

    await act(async () => refusals.forEach((refuse) => refuse()));
    expect(props().settings?.model).toBe('sonnet');
  });

  it('shows the member’s own threshold again when the daemon refuses the new one', async () => {
    const offer = offerOf({ applyAutoCompact: vi.fn(async () => false) });
    await render(offer);

    await act(async () => {
      props().settings!.onAutoCompactChange!(60);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(props().settings?.autoCompactPercent).toBeNull();
  });

  it('changes the lead’s mode by its own call, where the run takes one', async () => {
    const approval = {
      capabilityFor: () => undefined,
      apply: vi.fn(async () => true),
    };
    const offer = offerOf({
      targetOf: () => ({ ...LEAD, approval: 'ask' }),
      approval,
    });
    await render(offer);

    await act(async () => {
      props().settings!.onApprovalChange('auto');
    });

    expect(approval.apply).toHaveBeenCalledExactlyOnceWith('lead', 'auto');
    expect(offer.apply).not.toHaveBeenCalled();
    expect(props().settings?.approval).toBe('auto');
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
});
