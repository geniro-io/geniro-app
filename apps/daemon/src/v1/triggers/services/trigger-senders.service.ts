import { randomInt } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { safeEqual } from '../../../auth/safe-equal';
import { TriggerOwnerDao } from '../dao/trigger-owner.dao';
import { TriggerOwner } from '../entity/trigger-owner.entity';
import type { TriggerSender, TriggerSource } from '../triggers.types';
import { TriggerEventBus } from './trigger-events.bus';

export const OWNER_CODE_TTL_MS = 10 * 60_000;
/** No letter or digit that reads as another one. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 10;

/** In `claimedBy` of an owner no message made one. */
const SIGNED_IN = 'signed-in';

export interface OwnerCode {
  value: string;
  expiresAt: Date;
}

/**
 * Who may start, steer and answer agents from a source. Every message and
 * every button press is judged by {@link admits} and by nothing else.
 */
@Injectable()
export class TriggerSendersService {
  private readonly codes = new Map<TriggerSource, OwnerCode>();

  constructor(
    private readonly owners: TriggerOwnerDao,
    private readonly events: TriggerEventBus,
  ) {}

  ownerOf(source: TriggerSource): Promise<TriggerOwner | null> {
    return this.owners.of(source);
  }

  async admits(source: TriggerSource, sender: TriggerSender): Promise<boolean> {
    const owner = await this.owners.of(source);
    return (
      owner !== null &&
      owner.userId === sender.userId &&
      owner.workspaceId === sender.workspaceId
    );
  }

  /** The code whose sender becomes the owner; null once it ran out or was used. */
  codeOf(source: TriggerSource): OwnerCode | null {
    const code = this.codes.get(source);
    if (code === undefined || code.expiresAt.getTime() <= Date.now()) {
      this.codes.delete(source);
      return null;
    }
    return code;
  }

  issueCode(source: TriggerSource): OwnerCode {
    const code = {
      value: Array.from(
        { length: CODE_LENGTH },
        () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
      ).join(''),
      expiresAt: new Date(Date.now() + OWNER_CODE_TTL_MS),
    };
    this.codes.set(source, code);
    this.events.publish();
    return code;
  }

  /**
   * Make the sender of the standing code the owner; the code is spent by it.
   * When somebody else was the owner, `handOver` saves the new one together with
   * what goes with the old one.
   */
  async claim(
    source: TriggerSource,
    sender: TriggerSender,
    { text, externalId }: { text: string; externalId: string },
    handOver: (heir: TriggerOwner) => Promise<void>,
  ): Promise<boolean> {
    const code = this.codeOf(source);
    if (
      code === null ||
      !safeEqual(text.toUpperCase().replace(/[\s-]/g, ''), code.value)
    ) {
      return false;
    }
    this.codes.delete(source);
    try {
      const heir = ownerFrom(source, sender, externalId);
      const before = await this.owners.of(source);
      await (before !== null && !(await this.admits(source, sender))
        ? handOver(heir)
        : this.owners.bind(heir));
    } catch (error) {
      if (!this.codes.has(source)) {
        this.codes.set(source, code);
      }
      throw error;
    }
    this.events.publish();
    return true;
  }

  /** Make somebody the owner whom the source itself named at a sign-in on this Mac; a standing owner stays. */
  async appoint(source: TriggerSource, sender: TriggerSender): Promise<void> {
    if ((await this.owners.of(source)) !== null) {
      return;
    }
    this.codes.delete(source);
    await this.owners.bind(ownerFrom(source, sender, SIGNED_IN));
    this.events.publish();
  }

  async forget(source: TriggerSource): Promise<void> {
    this.codes.delete(source);
    await this.owners.remove(source);
  }
}

function ownerFrom(
  source: TriggerSource,
  sender: TriggerSender,
  claimedBy: string,
): TriggerOwner {
  return Object.assign(new TriggerOwner(), {
    source,
    ...sender,
    boundAt: new Date(),
    claimedBy,
  });
}
