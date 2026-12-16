import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { ReportPullRequestStandingsDto } from '../dto/pull-request-standings.dto';
import { PullRequestStandings } from '../services/pull-request-standings';
import { PullRequestStandingsController } from './pull-request-standings.controller';

const PR = { owner: 'acme', repo: 'web', number: 971 };

describe('PullRequestStandingsController', () => {
  it('hands out what is due and takes the answer in the same form', () => {
    const standings = new PullRequestStandings();
    const controller = new PullRequestStandingsController(standings);
    standings.watch([PR]);
    const [due] = controller.due();
    const body = ReportPullRequestStandingsDto.schema.parse({
      readings: [
        {
          pullRequest: due,
          standing: {
            state: 'merged',
            draft: false,
            checks: null,
            endedAt: '2026-12-16T10:00:00Z',
          },
        },
      ],
    });
    controller.report(body);
    expect(standings.of(PR)).toMatchObject({ state: 'merged' });
    expect(controller.due()).toEqual([]);
  });

  it('serves the path Electron main asks, desktop only', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, PullRequestStandingsController),
    ).toBe('v1/pull-requests');
    expect(
      Reflect.getMetadata(GUARDS_METADATA, PullRequestStandingsController),
    ).toContain(DesktopOnlyGuard);
  });
});
