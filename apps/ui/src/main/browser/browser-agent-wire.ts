import { z } from 'zod';

import {
  PLUGIN_PICTURE_MAX_WIDTH,
  PLUGIN_PICTURE_MIN_WIDTH,
} from '../../shared/artifact-preview-route';
import {
  BROWSER_TAB_NAME_MAX,
  BROWSER_TAB_NAME_PATTERN,
  PROFILE_COLORS,
} from '../../shared/contracts';
import { isPluginPagePath } from '../../shared/plugin-page-address';
import { THEME_IDS } from '../../shared/themes';

/**
 * One operation an agent asks of a chat's in-app browser, relayed by the
 * renderer from the daemon's `browser_request`.
 *
 * TWIN PARSER: `apps/daemon/src/v1/browser/browser.types.ts` (`BrowserOp`,
 * `BrowserRequest`, `BrowserReplySchema`).
 */
const cookieSchema = z.strictObject({
  name: z.string().min(1).max(4096),
  value: z.string().max(16_384),
  url: z.string().max(4096).optional(),
  domain: z.string().max(1024).optional(),
  path: z.string().max(4096).optional(),
  secure: z.boolean().optional(),
  httpOnly: z.boolean().optional(),
  sameSite: z
    .enum(['unspecified', 'no_restriction', 'lax', 'strict'])
    .optional(),
  expires: z.number().finite().optional(),
});

/** The viewport a screenshot may ask for, CSS pixels. TWIN: the same names in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const BROWSER_VIEWPORT_MIN = 200;
export const BROWSER_VIEWPORT_MAX_WIDTH = 3840;
export const BROWSER_VIEWPORT_MAX_HEIGHT = 4320;

/** The longest one wait may last. TWIN: `BROWSER_WAIT_MAX_MS` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const BROWSER_WAIT_MAX_MS = 60_000;

const tab = z.string().min(1).max(128);
const tabName = z
  .string()
  .min(1)
  .max(BROWSER_TAB_NAME_MAX)
  .regex(BROWSER_TAB_NAME_PATTERN);
const tabColor = z.enum(PROFILE_COLORS);
const ref = z.string().min(1).max(32);

/**
 * The page `show_artifact` previews, as the daemon serves it under a one-time key.
 * TWIN: `artifactPreviewPath` in `apps/daemon/src/v1/agents/services/artifact-preview.service.ts`.
 */
export const ARTIFACT_PREVIEW_PATH =
  /^\/v1\/artifacts\/preview\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\?key=[0-9a-f]{64}$/;

/** The themes a preview is drawn in. TWIN: `ARTIFACT_PREVIEW_THEMES` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const ARTIFACT_PREVIEW_THEMES = ['light', 'dark'] as const;

/** The windows one theme may be drawn in: the first, and one more when it misses its deadline. TWIN: the same name in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const ARTIFACT_PREVIEW_ATTEMPTS = 2;

/** One address per window a theme may be drawn in, in the order they are opened. */
const previewAddresses = z
  .array(z.string().regex(ARTIFACT_PREVIEW_PATH))
  .length(ARTIFACT_PREVIEW_ATTEMPTS);

/** The contrast under which a preview reports a text as unreadable. TWIN: `UNREADABLE_CONTRAST` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const UNREADABLE_CONTRAST = 3;

export const browserOpSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('open'),
    url: z.string().min(1).max(8192),
    ownCookies: z
      .strictObject({
        label: z.string().min(1).max(64),
        cookies: z.array(cookieSchema).max(200),
      })
      .optional(),
    name: tabName.optional(),
    color: tabColor.optional(),
  }),
  z.strictObject({
    kind: z.literal('label'),
    tab,
    name: tabName.optional(),
    color: tabColor.optional(),
  }),
  z.strictObject({
    kind: z.literal('width'),
    tab,
    width: z.enum(['phone', 'desktop', 'pane']),
  }),
  z.strictObject({
    kind: z.literal('navigate'),
    tab,
    url: z.string().min(1).max(8192),
    force: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal('snapshot'),
    tab,
    interactive: z.boolean(),
    text: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('click'), tab, ref }),
  z.strictObject({
    kind: z.literal('type'),
    tab,
    ref,
    text: z.string().max(65_536),
    submit: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('press'),
    tab,
    key: z.string().min(1).max(64),
  }),
  z.strictObject({
    kind: z.literal('select'),
    tab,
    ref,
    values: z.array(z.string().max(4096)).max(100),
  }),
  z.strictObject({
    kind: z.literal('scroll'),
    tab,
    ref: ref.optional(),
    dy: z.number().finite().optional(),
  }),
  z.strictObject({
    kind: z.literal('screenshot'),
    tab,
    fullPage: z.boolean(),
    view: z.boolean(),
    width: z
      .number()
      .int()
      .min(BROWSER_VIEWPORT_MIN)
      .max(BROWSER_VIEWPORT_MAX_WIDTH)
      .optional(),
    height: z
      .number()
      .int()
      .min(BROWSER_VIEWPORT_MIN)
      .max(BROWSER_VIEWPORT_MAX_HEIGHT)
      .optional(),
  }),
  z.strictObject({ kind: z.literal('console'), tab }),
  z.strictObject({
    kind: z.literal('evaluate'),
    tab,
    expression: z.string().min(1).max(65_536),
  }),
  z.strictObject({
    kind: z.literal('waitFor'),
    tab,
    text: z.string().min(1).max(500).optional(),
    gone: z.string().min(1).max(500).optional(),
    expression: z.string().min(1).max(65_536).optional(),
    timeoutMs: z.number().int().min(1).max(BROWSER_WAIT_MAX_MS),
  }),
  z.strictObject({ kind: z.literal('tabs') }),
  z.strictObject({ kind: z.literal('close'), tab }),
  z.strictObject({
    kind: z.literal('setCookies'),
    tab: tab.optional(),
    cookies: z.array(cookieSchema).min(1).max(200),
  }),
  z.strictObject({
    kind: z.literal('getCookies'),
    tab: tab.optional(),
    url: z.string().max(8192).optional(),
  }),
  z.strictObject({
    kind: z.literal('clearCookies'),
    tab: tab.optional(),
    domain: z.string().max(1024).optional(),
  }),
  z.strictObject({
    kind: z.literal('artifactPreview'),
    pages: z.strictObject({
      light: previewAddresses,
      dark: previewAddresses,
    }),
  }),
  z.strictObject({
    kind: z.literal('pluginPicture'),
    src: z.string().refine(isPluginPagePath, 'is not a plugin page'),
    width: z
      .number()
      .int()
      .min(PLUGIN_PICTURE_MIN_WIDTH)
      .max(PLUGIN_PICTURE_MAX_WIDTH),
    theme: z.enum(THEME_IDS),
    sample: z.unknown(),
  }),
  z.strictObject({
    kind: z.literal('codeStamp'),
    folder: z.string().min(1).max(4096).startsWith('/'),
    touchedSince: z.number().finite().optional(),
  }),
]);

export type BrowserOp = z.infer<typeof browserOpSchema>;
export type BrowserCookieInput = z.infer<typeof cookieSchema>;

export const browserRequestSchema = z.strictObject({
  id: z.string().min(1).max(128),
  runId: z.string().min(1).max(128),
  memberName: z.string().max(256),
  op: browserOpSchema,
  allowedHosts: z.array(z.string().max(1024)).nullable(),
});

export type BrowserRequest = z.infer<typeof browserRequestSchema>;

/** One text a preview found hard to read on the ground behind it. TWIN PARSER: `ContrastFindingSchema` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export interface ContrastFinding {
  text: string;
  color: string;
  ground: string;
  ratio: number;
  where: string | null;
}

/** The texts a preview could not score: how many, and one example per reason. TWIN PARSER: `UnscoredTextsSchema` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export interface UnscoredTexts {
  count: number;
  examples: { text: string; why: string }[];
}

/** Each theme's one-time addresses of a previewed page, one per window. */
export type ArtifactPreviewPages = Record<
  (typeof ARTIFACT_PREVIEW_THEMES)[number],
  string[]
>;

/** The longest line of `PreviewUnsettled.waitedFor`. TWIN: the same name in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const PREVIEW_WAITED_LINE_MAX = 600;

/** A page pictured before it finished drawing: why, and whether its texts were scanned. TWIN PARSER: `PreviewUnsettledSchema` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export interface PreviewUnsettled {
  waitedFor: string[];
  scanned: boolean;
}

/** A page drawn in one theme. TWIN PARSER: `PreviewShotSchema` in `apps/daemon/src/v1/browser/browser.types.ts`. */
export interface PreviewShot {
  theme: (typeof ARTIFACT_PREVIEW_THEMES)[number];
  png: string;
  height: number;
  clipped: boolean;
  findings: ContrastFinding[];
  more: number;
  unscored: UnscoredTexts;
  unsettled?: PreviewUnsettled;
}

/** A plugin's page to picture on its sample, as the daemon asks for it. */
export type PluginPictureInput = Omit<
  Extract<BrowserOp, { kind: 'pluginPicture' }>,
  'kind'
>;

/** The picture of a plugin's page and the height it shows, CSS pixels. */
export interface PluginPicture {
  png: string;
  height: number;
}

export type BrowserReply =
  | {
      id: string;
      ok: true;
      text: string;
      png?: string;
      viewPng?: string;
      tab?: string;
      shots?: PreviewShot[];
      /** The height `png` shows of a pictured plugin page, CSS pixels. */
      pictureHeight?: number;
    }
  | {
      id: string;
      ok: false;
      error: string;
      /** The operation failed inside geniro rather than being refused. TWIN: `HostToolFailureSchema` in the daemon's `agents/chat.types.ts`. */
      failure?: 'timeout' | 'internal';
    };

/**
 * The most base64 a screenshot reply may carry. TWIN: `BROWSER_REPLY_MAX_BYTES`
 * in `apps/daemon/src/v1/browser/browser.types.ts`, the socket's message ceiling,
 * of which this leaves headroom for the rest of the reply.
 */
export const BROWSER_SCREENSHOT_MAX_BASE64 = 12 * 1024 * 1024;
