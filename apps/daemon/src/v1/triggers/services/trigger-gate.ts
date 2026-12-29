import { Injectable } from '@nestjs/common';

import { KeyedChain } from '../../agents/utils/keyed-chain';
import type { TriggerSource } from '../triggers.types';

/**
 * One at a time for each source: whoever is heard is judged, and what they said
 * is kept or acted on, in here together, and so is every change of who that is.
 * What was admitted before such a change is written before it too, so the change
 * takes it along; nothing admitted before is written after.
 *
 * Only reads and writes of the database and answers to a waiting card belong in
 * here, never a post to the source or a message to an agent.
 */
@Injectable()
export class TriggerGate {
  private readonly chain = new KeyedChain();

  run<T>(source: TriggerSource, work: () => Promise<T>): Promise<T> {
    return this.chain.run(source, work);
  }
}
