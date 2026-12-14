import { describe, expect, it } from 'vitest';

import type { ConfigProfile } from '../../shared/contracts';
import {
  detection,
  updateAvailable,
  waitingShare,
} from '../__tests__/settings-attention-fixtures';
import {
  configDirName,
  reportedNoticeReadings,
  shareWaitOf,
  shareWaitsByPlace,
} from './settings-attention';

describe('shareWaitsByPlace', () => {
  it('folds every waiting share of one place into one entry, counting them', () => {
    expect(
      shareWaitsByPlace([
        waitingShare('s1', 'gcs', 'Google Cloud'),
        waitingShare('s2', 'gcs', 'Google Cloud'),
        waitingShare('s3', 's3', 'Amazon S3'),
      ]),
    ).toEqual([
      {
        destinationId: 's3',
        label: 'Amazon S3',
        reason: 'Sign-in required (gcloud)',
        count: 1,
        shareIds: ['s3'],
      },
      {
        destinationId: 'gcs',
        label: 'Google Cloud',
        reason: 'Sign-in required (gcloud)',
        count: 2,
        shareIds: ['s1', 's2'],
      },
    ]);
  });

  it('leaves out shares that wait on nothing', () => {
    expect(
      shareWaitsByPlace([
        waitingShare('s1', 'gcs', 'Google Cloud', 'live'),
        waitingShare('s2', 'gcs', 'Google Cloud', 'failed'),
      ]),
    ).toEqual([]);
  });
});

describe('configDirName', () => {
  it('names a configuration by its saved name, else by its folder', () => {
    const profiles: ConfigProfile[] = [
      {
        id: 'p',
        name: 'Work',
        agent: 'claude',
        dir: '/cfg/work',
        color: 'blue',
      },
    ];
    expect(configDirName('/cfg/work', profiles)).toBe('Work');
    expect(configDirName('/cfg/home/', profiles)).toBe('home');
  });
});

describe('reportedNoticeReadings', () => {
  it('leaves out what Electron main has not read yet', () => {
    expect(reportedNoticeReadings(null)).toEqual([]);
  });

  it('names each CLI update and each signed-out account as the notices key them', () => {
    expect(
      reportedNoticeReadings([
        detection('claude', { update: updateAvailable('2.0.0') }),
        detection('codex', {
          loggedIn: false,
          profileLogins: { '/cfg/work': false },
        }),
      ]),
    ).toEqual([
      { kind: 'agent-updates', items: ['claude@2.0.0'], unsettled: ['codex@'] },
      {
        kind: 'agent-sign-in',
        items: ['codex:', 'codex:/cfg/work'],
        unsettled: [],
      },
    ]);
  });

  it('never reports the Geniro update, which the Command Center draws no card for', () => {
    const kinds = reportedNoticeReadings([
      detection('claude', { update: updateAvailable('2.0.0') }),
    ]).map((reading) => reading.kind);
    expect(kinds).not.toContain('app-update');
  });

  it('leaves out a login macOS withholds, so a sign-in notice about it closes', () => {
    expect(
      reportedNoticeReadings([
        detection('claude', {
          loggedIn: null,
          loginUnreadable: true,
          profileLogins: { '/cfg/work': null, '/cfg/home': false },
          unreadableProfiles: ['/cfg/work'],
        }),
      ]).find(({ kind }) => kind === 'agent-sign-in'),
    ).toEqual({
      kind: 'agent-sign-in',
      items: ['claude:/cfg/home'],
      unsettled: [],
    });
  });

  it('reports what is not known right now as unsettled, never as nothing waiting', () => {
    expect(
      reportedNoticeReadings([
        detection('claude', {
          loggedIn: null,
          profileLogins: { '/cfg/work': null, '/cfg/home': false },
        }),
        detection('codex', { found: false, loggedIn: null }),
      ]),
    ).toEqual([
      { kind: 'agent-updates', items: [], unsettled: ['claude@'] },
      {
        kind: 'agent-sign-in',
        items: ['claude:/cfg/home'],
        unsettled: ['claude:', 'claude:/cfg/work'],
      },
    ]);
  });

  it('reports a kind it read with nothing waiting as empty, so its notice closes', () => {
    expect(
      reportedNoticeReadings([
        detection('claude', {
          update: {
            available: false,
            latestVersion: null,
            checkUnavailableReason: null,
          },
        }),
      ]),
    ).toEqual([
      { kind: 'agent-updates', items: [], unsettled: [] },
      { kind: 'agent-sign-in', items: [], unsettled: [] },
    ]);
  });
});

describe('shareWaitOf', () => {
  it('finds the place a share-sign-in notice is keyed by', () => {
    const waits = shareWaitsByPlace([
      waitingShare('s1', 'gcs', 'Google Cloud'),
      waitingShare('s2', 'aws', 'Amazon S3'),
    ]);
    expect(shareWaitOf(waits, 'share-sign-in:gcs')?.label).toBe('Google Cloud');
    expect(shareWaitOf(waits, 'share-sign-in:azure')).toBeNull();
  });
});
