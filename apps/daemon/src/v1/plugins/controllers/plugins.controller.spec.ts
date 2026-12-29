import { describe, expect, it } from 'vitest';

import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import type { PluginPreviewsService } from '../services/plugin-previews.service';
import type { PluginScheduleService } from '../services/plugin-schedule.service';
import type { PluginsService } from '../services/plugins.service';
import { PluginsController } from './plugins.controller';

describe('PluginsController', () => {
  it('asks for a preview as a paired device exactly when the gateway marked the request', async () => {
    const asked: [string, boolean][] = [];
    const preview = async (named: string, remote: boolean) => {
      asked.push([named, remote]);
      return { id: 'p', key: null, sample: null };
    };
    const controller = new PluginsController(
      {} as PluginsService,
      {
        ofProposal: preview,
        ofPlugin: preview,
      } as unknown as PluginPreviewsService,
      {} as PluginScheduleService,
    );
    const remote = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };

    await controller.previewProposal('card', remote);
    await controller.preview('deploys', remote);
    await controller.previewProposal('card', {});
    await controller.preview('deploys', {});

    expect(asked).toEqual([
      ['card', true],
      ['deploys', true],
      ['card', false],
      ['deploys', false],
    ]);
  });
});
