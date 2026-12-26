import { hiddenCharactersOf } from '../../agents/utils/hidden-text';
import {
  PLUGIN_MANIFEST,
  type PluginFileContent,
  type PluginFileEntry,
  type PluginSiteEntry,
} from '../plugins.types';
import {
  comparePluginFiles,
  type PluginFiles,
  type PluginFolderFile,
} from './plugin-folder';
import { pluginMediaType } from './plugin-page-html';
import { readPluginSite } from './plugin-sites';

const HIDDEN_NAMED = 10;

function textOf({ bytes }: PluginFolderFile): string | null {
  if (bytes.includes(0)) {
    return null;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function pictureOf(path: string, { bytes }: PluginFolderFile): string | null {
  const type = pluginMediaType(path);
  return type?.startsWith('image/')
    ? `data:${type};base64,${bytes.toString('base64')}`
    : null;
}

const isPicture = (path: string): boolean =>
  pluginMediaType(path)?.startsWith('image/') ?? false;

/** What a review lists: `plugin.yaml` first, then what changed, then the rest. */
export function describePluginFiles(
  approved: PluginFiles | null,
  files: PluginFiles,
): PluginFileEntry[] {
  const rank = ({ path, change }: { path: string; change: string }): number =>
    (change === 'unchanged' ? 2 : 0) + (path === PLUGIN_MANIFEST ? 0 : 1);
  return comparePluginFiles(approved, files)
    .sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1))
    .map(({ path, change }) => {
      const file = (files.get(path) ?? approved?.get(path))!;
      const text = textOf(file);
      return {
        path,
        size: file.bytes.length,
        change,
        kind: isPicture(path) ? 'picture' : text === null ? 'other' : 'text',
        hidden:
          text === null || change === 'unchanged' || change === 'removed'
            ? []
            : hiddenCharactersOf(text).slice(0, HIDDEN_NAMED),
      };
    });
}

export function describePluginSites(
  approved: readonly string[],
  sites: readonly string[],
): PluginSiteEntry[] {
  return sites.map((site) => {
    const read = readPluginSite(site);
    return {
      site,
      isNew: !approved.includes(site),
      plain: read.ok && read.site.plain,
    };
  });
}

/** One file as a review shows it beside the approved one, or null when neither has it. */
export function pluginFileContent(
  path: string,
  approved: PluginFiles | null,
  files: PluginFiles,
): PluginFileContent | null {
  const now = files.get(path);
  const before = approved?.get(path);
  if (now === undefined && before === undefined) {
    return null;
  }
  return {
    path,
    text: now === undefined ? null : textOf(now),
    approvedText: before === undefined ? null : textOf(before),
    picture: now === undefined ? null : pictureOf(path, now),
    approvedPicture: before === undefined ? null : pictureOf(path, before),
  };
}
