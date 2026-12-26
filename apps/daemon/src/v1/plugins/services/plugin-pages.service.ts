import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { mintToken } from '../../../auth/mint-token';
import { safeEqual } from '../../../auth/safe-equal';
import { registerSecret } from '../../diagnostics/utils/redact';
import type { PluginPage, StoredPlugin } from '../plugins.types';
import {
  buildPluginPage,
  type BuiltPluginPage,
  type PluginPageSource,
} from '../utils/plugin-page-html';
import { PluginStoreService } from './plugin-store.service';

/** How many previews are kept at once: a card and a review on a few clients. */
const PREVIEWS_KEPT = 40;

interface ServedPage {
  key: string;
  built: BuiltPluginPage;
}

interface PluginServedPage extends ServedPage {
  id: string;
  slug: string;
  contentHash: string;
  open: boolean;
}

export interface PluginPageReading {
  page: PluginPage | null;
  /** Why an approved page cannot be drawn, or null. */
  error: string | null;
}

/**
 * The pages plugins are framed from, each built from the approved copy and
 * served under a random id and a 256-bit key of its own, in memory only.
 *
 * One id stands per plugin, version and network state for the daemon's life: an
 * id made on every read would reload the frame in the middle of a press. `open`
 * may reach the sites the plugin names, and only while the plugin is approved;
 * found changed, its block is handed the shut page instead. A preview is always
 * shut, never acts, and says so by a separate map.
 */
@Injectable()
export class PluginPagesService {
  private readonly served = new Map<string, PluginServedPage>();
  private readonly previews = new Map<string, ServedPage>();

  constructor(private readonly store: PluginStoreService) {}

  /** The page of a stored plugin's approved copy; the ones it replaces are dropped. */
  pageOf({ slug, state, approved }: StoredPlugin): PluginPageReading {
    const plugin = approved?.plugin ?? null;
    const open = state === 'approved';
    const held = [...this.served.values()].filter((page) => page.slug === slug);
    for (const page of held) {
      if (
        approved === null ||
        page.contentHash !== approved.contentHash ||
        (page.open && !open)
      ) {
        this.served.delete(page.id);
      }
    }
    if (approved === null || plugin?.page === undefined) {
      return { page: null, error: approved?.error ?? null };
    }
    const standing = held.find(
      (page) => this.served.has(page.id) && page.open === open,
    );
    if (standing !== undefined) {
      return {
        page: { id: standing.id, key: standing.key, open },
        error: null,
      };
    }
    const built = buildPluginPage(
      {
        files: approved.files,
        page: plugin.page,
        sites: plugin.sites ?? [],
      },
      { open, acts: true },
    );
    if (!built.ok) {
      return { page: null, error: built.error };
    }
    const page: PluginServedPage = {
      id: randomUUID(),
      key: this.mintKey(),
      built,
      slug,
      contentHash: approved.contentHash,
      open,
    };
    this.served.set(page.id, page);
    return { page: { id: page.id, key: page.key, open }, error: null };
  }

  /** A page nobody approved yet, for the card and the review. */
  preview(source: PluginPageSource): { id: string; key: string } | null {
    const built = buildPluginPage(source, { open: false, acts: false });
    if (!built.ok) {
      return null;
    }
    const id = randomUUID();
    const key = this.mintKey();
    this.previews.set(id, { key, built });
    if (this.previews.size > PREVIEWS_KEPT) {
      this.previews.delete(this.previews.keys().next().value!);
    }
    return { id, key };
  }

  previewKey(id: string): string | null {
    return this.previews.get(id)?.key ?? null;
  }

  /** Drop every page of a deleted plugin. */
  forget(slug: string): void {
    for (const page of [...this.served.values()]) {
      if (page.slug === slug) {
        this.served.delete(page.id);
      }
    }
  }

  /**
   * The document behind an address, or the one null. An open page is judged
   * again as it is asked for: a plugin changed or switched off since is not
   * served a page with a network.
   */
  async document(id: string, key: string): Promise<BuiltPluginPage | null> {
    const page = this.served.get(id) ?? this.previews.get(id);
    if (page === undefined || !safeEqual(page.key, key)) {
      return null;
    }
    const served = this.served.get(id);
    if (served?.open === true) {
      const stored = await this.store.get(served.slug);
      if (
        stored?.state !== 'approved' ||
        stored.plugin?.enabled !== true ||
        stored.approved?.contentHash !== served.contentHash
      ) {
        this.served.delete(id);
        return null;
      }
    }
    return page.built;
  }

  private mintKey(): string {
    const key = mintToken();
    registerSecret(key, 'plugin page key');
    return key;
  }
}
