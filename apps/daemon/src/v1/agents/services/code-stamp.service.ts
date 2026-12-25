import { Injectable } from '@nestjs/common';

import {
  BROWSER_NO_WINDOW_REASON,
  BrowserBridgeService,
} from '../../browser/services/browser-bridge.service';
import {
  type CodeStampReading,
  CodeStampReadingSchema,
} from '../chat.types';
import { parseJsonColumn } from '../utils/json-util';

const unread = (note: CodeStampReading['note']): CodeStampReading => ({
  stamp: null,
  note,
  touched: [],
});

/**
 * Which code a folder holds now. The daemon runs no git: Electron main reads it
 * over the window's bridge, so with no Geniro window there is no stamp.
 */
@Injectable()
export class CodeStampService {
  constructor(private readonly bridge: BrowserBridgeService) {}

  /** Never throws. */
  async read(
    runId: string,
    folder: string,
    touchedSince?: number,
  ): Promise<CodeStampReading> {
    const outcome = await this.bridge.request({
      runId,
      memberName: '',
      op: {
        kind: 'codeStamp',
        folder,
        ...(touchedSince === undefined ? {} : { touchedSince }),
      },
      allowedHosts: [],
    });
    if (outcome.status !== 'done') {
      return unread(
        outcome.reason === BROWSER_NO_WINDOW_REASON
          ? 'no_window'
          : outcome.failure === 'timeout'
            ? 'timed_out'
            : 'failed',
      );
    }
    const reading = CodeStampReadingSchema.safeParse(
      parseJsonColumn(outcome.text),
    );
    return reading.success ? reading.data : unread('failed');
  }
}
