import { z } from 'zod';

import {
  type HostToolFailure,
  HostToolFailureSchema,
  type RunGroupColor,
} from '../agents/chat.types';

/** How long the daemon waits on the desktop window for one browser operation. */
export const BROWSER_REQUEST_TIMEOUT_MS = 20_000;

/** How long `browser_wait_for` waits when the call does not say, and the longest it may. */
export const BROWSER_WAIT_DEFAULT_MS = 15_000;
export const BROWSER_WAIT_MAX_MS = 60_000;

/** What the daemon allows the window past a wait's own time limit to answer it. */
export const BROWSER_WAIT_REPLY_MARGIN_MS = 5_000;

/**
 * The longer wait for an artifact preview, whose window draws a page twice and
 * pictures it as drawn when it never settles; it covers `ARTIFACT_PREVIEW_DEADLINE_MS`
 * per attempt in `apps/ui/src/main/artifact-preview.ts`.
 */
export const ARTIFACT_PREVIEW_REQUEST_TIMEOUT_MS = 45_000;

/**
 * The largest socket message the daemon takes, sized for a `browser_reply`
 * carrying a screenshot; socket.io's 1 MB default would drop the connection.
 * TWIN: `BROWSER_SCREENSHOT_MAX_BASE64` in `apps/ui/src/main/browser/browser-agent-wire.ts` stays below it.
 */
export const BROWSER_REPLY_MAX_BYTES = 16 * 1024 * 1024;

/** The viewport a screenshot may ask for, CSS pixels. TWIN: the same names in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export const BROWSER_VIEWPORT_MIN = 200;
export const BROWSER_VIEWPORT_MAX_WIDTH = 3840;
export const BROWSER_VIEWPORT_MAX_HEIGHT = 4320;

/** The longest name a tab may carry. TWIN: `BROWSER_TAB_NAME_MAX` in `apps/ui/src/shared/contracts.ts`. */
export const BROWSER_TAB_NAME_MAX = 60;

/** A tab's colour: the daemon's palette, `RUN_GROUP_COLORS`. TWIN: `PROFILE_COLORS` in `apps/ui/src/shared/contracts.ts`. */
export type BrowserTabColor = RunGroupColor;

/** TWIN: `BROWSER_TAB_NAME_PATTERN` in `apps/ui/src/shared/contracts.ts`. */
export const BROWSER_TAB_NAME_PATTERN = /^[^\p{Cc}\p{Cf}]*$/u;

/** One cookie an agent puts into a browser jar. */
export interface BrowserCookieInput {
  name: string;
  value: string;
  url?: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
  /** Seconds since the epoch; absent is a session cookie. */
  expires?: number;
}

/**
 * One operation an agent asks of a chat's in-app browser, as it travels to
 * the desktop window. TWIN PARSER: `apps/ui/src/main/browser/browser-agent-wire.ts`.
 */
export type BrowserOp =
  | {
      kind: 'open';
      url: string;
      ownCookies?: { label: string; cookies: BrowserCookieInput[] };
      name?: string;
      color?: BrowserTabColor;
    }
  | { kind: 'label'; tab: string; name?: string; color?: BrowserTabColor }
  | { kind: 'navigate'; tab: string; url: string; force?: boolean }
  | { kind: 'snapshot'; tab: string; interactive: boolean; text: boolean }
  | { kind: 'click'; tab: string; ref: string }
  | { kind: 'type'; tab: string; ref: string; text: string; submit: boolean }
  | { kind: 'press'; tab: string; key: string }
  | { kind: 'select'; tab: string; ref: string; values: string[] }
  | { kind: 'scroll'; tab: string; ref?: string; dy?: number }
  | {
      kind: 'screenshot';
      tab: string;
      fullPage: boolean;
      view: boolean;
      width?: number;
      height?: number;
    }
  | { kind: 'console'; tab: string }
  | { kind: 'evaluate'; tab: string; expression: string }
  | {
      kind: 'waitFor';
      tab: string;
      text?: string;
      gone?: string;
      expression?: string;
      timeoutMs: number;
    }
  | { kind: 'tabs' }
  | { kind: 'close'; tab: string }
  | { kind: 'setCookies'; tab?: string; cookies: BrowserCookieInput[] }
  | { kind: 'getCookies'; tab?: string; url?: string }
  | { kind: 'clearCookies'; tab?: string; domain?: string }
  | {
      kind: 'artifactPreview';
      /** One address per window each theme may be drawn in, in the order they are opened. */
      pages: Record<(typeof ARTIFACT_PREVIEW_THEMES)[number], string[]>;
    }
  | {
      /** A plugin's page as the window draws it on `sample`: its answer is `png` and `pictureHeight`. */
      kind: 'pluginPicture';
      src: string;
      width: number;
      theme: string;
      sample: unknown;
    }
  | {
      /**
       * Which code a folder holds now, read by Electron main since the daemon
       * runs no git. It answers `CodeStampReading` as the reply's text.
       */
      kind: 'codeStamp';
      folder: string;
      /** Also name files git shows changed that were written after this moment (ms). */
      touchedSince?: number;
    };

export type BrowserOpKind = BrowserOp['kind'];

/**
 * `browser_request`: daemon → the registered desktop socket.
 *
 * `allowedHosts` is the set a navigation the operation causes may reach
 * without the user's approval; null means any (the chat is in `auto`, or the
 * user allowed every host for this session).
 */
export interface BrowserRequest {
  id: string;
  runId: string;
  memberName: string;
  op: BrowserOp;
  allowedHosts: string[] | null;
}

/** The contrast under which a preview reports a text as unreadable. TWIN: `UNREADABLE_CONTRAST` in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export const UNREADABLE_CONTRAST = 3;

/** The themes a preview is drawn in. TWIN: `ARTIFACT_PREVIEW_THEMES` in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export const ARTIFACT_PREVIEW_THEMES = ['light', 'dark'] as const;

/** The windows one theme may be drawn in: the first, and one more when it misses its deadline. TWIN: the same name in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export const ARTIFACT_PREVIEW_ATTEMPTS = 2;

/** One text the preview found hard to read on the ground behind it. TWIN PARSER: `apps/ui/src/main/browser/browser-agent-wire.ts`. */
const ContrastFindingSchema = z.strictObject({
  text: z.string().max(200),
  color: z.string().max(32),
  ground: z.string().max(32),
  ratio: z.number().finite().nonnegative(),
  where: z.string().max(200).nullable(),
});

export type ContrastFinding = z.infer<typeof ContrastFindingSchema>;

/** The texts a preview could not score: how many, and one example per reason. TWIN PARSER: `UnscoredTexts` in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
const UnscoredTextsSchema = z.strictObject({
  count: z.number().int().nonnegative(),
  examples: z
    .array(
      z.strictObject({ text: z.string().max(200), why: z.string().max(80) }),
    )
    .max(4),
});

export type UnscoredTexts = z.infer<typeof UnscoredTextsSchema>;

/** The longest line of `unsettled.waitedFor`. TWIN: the same name in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export const PREVIEW_WAITED_LINE_MAX = 600;

/** TWIN PARSER: `PreviewUnsettled` in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
const PreviewUnsettledSchema = z.strictObject({
  waitedFor: z.array(z.string().max(PREVIEW_WAITED_LINE_MAX)).min(1).max(8),
  scanned: z.boolean(),
});

/** A page drawn in one theme by the frame the user sees: its picture, what reads badly in it and what it could not score. */
const PreviewShotSchema = z.strictObject({
  theme: z.enum(ARTIFACT_PREVIEW_THEMES),
  png: z.string(),
  height: z.number().int().nonnegative(),
  clipped: z.boolean(),
  findings: z.array(ContrastFindingSchema).max(100),
  more: z.number().int().nonnegative(),
  unscored: UnscoredTextsSchema,
  unsettled: PreviewUnsettledSchema.optional(),
});

export type PreviewShot = z.infer<typeof PreviewShotSchema>;

/** TWIN PARSER: `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export const BrowserReplySchema = z.union([
  z.strictObject({
    id: z.string().min(1),
    ok: z.literal(true),
    text: z.string(),
    png: z.string().optional(),
    viewPng: z.string().optional(),
    tab: z.string().optional(),
    shots: z.array(PreviewShotSchema).max(2).optional(),
    pictureHeight: z.number().int().nonnegative().optional(),
  }),
  z.strictObject({
    id: z.string().min(1),
    ok: z.literal(false),
    error: z.string(),
    failure: HostToolFailureSchema.optional(),
  }),
]);

/** `browser_reply`: the desktop socket → daemon. */
export type BrowserReply = z.infer<typeof BrowserReplySchema>;

/** What a bridge request ended as, for the tool to word. */
export type BrowserOutcome =
  | {
      status: 'done';
      text: string;
      png?: string;
      viewPng?: string;
      tab?: string;
      shots?: PreviewShot[];
      pictureHeight?: number;
    }
  | {
      status: 'failed';
      reason: string;
      failure?: HostToolFailure;
      /** The user's Stop ended it. */
      stopped?: true;
      /** The Mac the chat was started from has not heard its user allow that host. */
      unapproved?: true;
    };
