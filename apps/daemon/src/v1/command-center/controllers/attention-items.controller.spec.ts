import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import {
  CreateUserItemSchema,
  UpdateUserItemSchema,
} from '../command-center.types';
import type { UserItemsService } from '../services/user-items.service';
import { AttentionItemsController } from './attention-items.controller';

const ROUTES = ['list', 'create', 'update', 'remove'] as const;

describe('AttentionItemsController', () => {
  it('is open to a paired device: no route carries a desktop guard', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AttentionItemsController),
    ).toBeUndefined();
    for (const route of ROUTES) {
      expect(
        Reflect.getMetadata(
          GUARDS_METADATA,
          AttentionItemsController.prototype[route],
        ),
        route,
      ).toBeUndefined();
    }
  });

  it('answers the open items under one key', async () => {
    const list = vi.fn(() => Promise.resolve([]));
    const controller = new AttentionItemsController({
      list,
    } as unknown as UserItemsService);

    expect(await controller.list()).toEqual({ items: [] });
  });

  it('takes an item with its words trimmed, and refuses blank or endless words, an unknown action or a non-web link', () => {
    expect(CreateUserItemSchema.parse({ text: '  Call the bank ' }).text).toBe(
      'Call the bank',
    );
    for (const body of [
      { text: '   ' },
      { text: 'x'.repeat(501) },
      { text: 'x', action: 'delete' },
      { text: 'x', prUrl: 'javascript:alert(1)' },
    ]) {
      expect(
        CreateUserItemSchema.safeParse(body).success,
        JSON.stringify(body).slice(0, 60),
      ).toBe(false);
    }
    expect(UpdateUserItemSchema.safeParse({ text: '  ' }).success).toBe(false);
    expect(UpdateUserItemSchema.safeParse({ done: false }).success).toBe(true);
  });
});
