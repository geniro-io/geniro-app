import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import type { PluginPicture, PluginPreview } from '../plugins.types';
import { readPluginText } from '../utils/plugin-file';
import type { PluginFiles } from '../utils/plugin-folder';
import { PluginPagesService } from './plugin-pages.service';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import { manifestText, PluginStoreService } from './plugin-store.service';

/** How many previews are remembered at once. */
const PREVIEWS_KEPT = 40;

interface HeldPreview {
  id: string;
  sample: unknown;
  pictures: Map<string, PluginPicture>;
}

/**
 * The page of a plugin nobody has approved yet, drawn on the agent's sample: for a
 * waiting card from its own copy, for a review from the live folder. The Mac frames
 * it; a paired device, whose browser cannot be held to no network, is never told
 * the page's key and gets a picture the Mac's own window makes.
 */
@Injectable()
export class PluginPreviewsService {
  private readonly held = new Map<string, HeldPreview>();

  constructor(
    private readonly store: PluginStoreService,
    private readonly proposals: PluginProposalFilesService,
    private readonly pages: PluginPagesService,
    private readonly bridge: BrowserBridgeService,
  ) {}

  async ofProposal(id: string, remote: boolean): Promise<PluginPreview> {
    const proposal = await this.proposals.read(id);
    if (proposal === null) {
      throw this.none('This card is closed, so its preview is gone');
    }
    return this.preview(
      proposal.folder.files,
      proposal.folder.hash,
      proposal.sample,
      remote,
    );
  }

  async ofPlugin(slug: string, remote: boolean): Promise<PluginPreview> {
    const stored = await this.store.getOrThrow(slug);
    const sample =
      stored.approved === null
        ? undefined
        : await this.store.sampleOf(slug, stored.approved.hash);
    return this.preview(stored.files, stored.hash, sample, remote);
  }

  /** The preview's page as the Mac's window draws it, kept per width and theme. */
  async picture(
    id: string,
    { width, theme }: { width: number; theme: string },
  ): Promise<PluginPicture> {
    const preview = [...this.held.values()].find((held) => held.id === id);
    const key = this.pages.previewKey(id);
    if (preview === undefined || key === null) {
      throw this.none('This preview is gone; open it again');
    }
    const kept = preview.pictures.get(`${width}:${theme}`);
    if (kept !== undefined) {
      return kept;
    }
    const outcome = await this.bridge.request({
      runId: `plugin-preview:${id}`,
      memberName: '',
      op: {
        kind: 'pluginPicture',
        src: `/v1/plugin-pages/${id}?key=${key}`,
        width,
        theme,
        sample: preview.sample,
      },
      allowedHosts: [],
    });
    if (outcome.status !== 'done' || outcome.png === undefined) {
      throw new ConflictException(
        'PLUGIN_NO_PICTURE',
        `No picture: ${outcome.status === 'done' ? 'the window sent none' : outcome.reason}`,
      );
    }
    const picture = { png: outcome.png, height: outcome.pictureHeight ?? 0 };
    preview.pictures.set(`${width}:${theme}`, picture);
    return picture;
  }

  private preview(
    files: PluginFiles,
    hash: string,
    sample: unknown,
    remote: boolean,
  ): PluginPreview {
    const read = readPluginText(manifestText(files));
    if (!read.ok || read.plugin.page === undefined) {
      throw this.none('This plugin has no page to preview');
    }
    if (sample === undefined) {
      throw this.none('There is no sample to draw this page with');
    }
    const version = `${hash}:${createHash('sha256').update(JSON.stringify(sample)).digest('hex')}`;
    const standing = this.held.get(version);
    const key =
      standing === undefined ? null : this.pages.previewKey(standing.id);
    if (standing !== undefined && key !== null) {
      return { id: standing.id, key: remote ? null : key, sample };
    }
    const page = this.pages.preview({
      files,
      page: read.plugin.page,
      sites: read.plugin.sites ?? [],
    });
    if (page === null) {
      throw this.none('This page cannot be built');
    }
    this.held.set(version, { id: page.id, sample, pictures: new Map() });
    if (this.held.size > PREVIEWS_KEPT) {
      this.held.delete(this.held.keys().next().value!);
    }
    return { id: page.id, key: remote ? null : page.key, sample };
  }

  private none(reason: string): NotFoundException {
    return new NotFoundException('PLUGIN_NO_PREVIEW', reason);
  }
}
