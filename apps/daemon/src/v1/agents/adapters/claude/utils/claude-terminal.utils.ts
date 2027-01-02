import { open, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  parseStartTimes,
  PROCESS_IDENTITY_TOLERANCE_MS,
} from '../../../../../utils/process-identity';
import { asNumber, asRecord, asString } from '../../../utils/json-util';
import { runPs } from '../../../utils/run-ps';
import {
  CLAUDE_HEADLESS_ENTRYPOINT,
  CLAUDE_LIVE_SESSIONS_DIR_NAME,
  CLAUDE_TERMINAL_ENTRYPOINT,
} from '../claude.const';
import { findSessionFile } from './claude-sessions.utils';

/** When each live pid started (epoch ms). A test seam. */
export type StartTimesReader = (
  pids: readonly number[],
) => Promise<ReadonlyMap<number, number>>;

const readStartTimes: StartTimesReader = async (pids) =>
  parseStartTimes(
    (await runPs(['-o', 'pid=,lstart=', '-p', pids.join(',')])) ?? '',
  );

const RECORD_FILE = /^\d+\.json$/;
/** A record is rewritten in place, so one read can meet it half written. */
const REREAD_MS = 50;
const READ_CHUNK_BYTES = 1024 * 1024;
const ENTRYPOINT = /"entrypoint":"([^"\\]*)"/g;
/** Longer than any `"entrypoint":"…"`, which two chunks may share. */
const OVERLAP_CHARS = 128;

/**
 * Whether a terminal of the user's has this conversation open. A record whose
 * process is gone, or whose pid now belongs to a process started after it was
 * written, is a leftover and holds nothing.
 */
export async function isClaudeConversationInTerminal(
  profileDirs: readonly string[],
  sessionId: string,
  startTimes: StartTimesReader = readStartTimes,
): Promise<boolean> {
  const records = (
    await Promise.all(profileDirs.map((dir) => terminalRecords(dir, sessionId)))
  ).flat();
  if (records.length === 0) {
    return false;
  }
  const started = await startTimes(records.map(({ pid }) => pid));
  return records.some(({ pid, writtenAt }) => {
    const actual = started.get(pid);
    return (
      actual !== undefined &&
      actual <= writtenAt + PROCESS_IDENTITY_TOLERANCE_MS
    );
  });
}

interface TerminalRecord {
  pid: number;
  writtenAt: number;
}

async function terminalRecords(
  profileDir: string,
  sessionId: string,
): Promise<TerminalRecord[]> {
  const dir = join(profileDir, CLAUDE_LIVE_SESSIONS_DIR_NAME);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => RECORD_FILE.test(name));
  } catch {
    return [];
  }
  const records = await Promise.all(
    names.map(async (name) => {
      const path = join(dir, name);
      const record = (await readRecord(path)) ?? (await rereadRecord(path));
      const pid = asNumber(record?.pid);
      const writtenAt = asNumber(record?.startedAt);
      return record !== null &&
        pid !== null &&
        writtenAt !== null &&
        asString(record.sessionId) === sessionId &&
        asString(record.entrypoint) === CLAUDE_TERMINAL_ENTRYPOINT
        ? [{ pid, writtenAt }]
        : [];
    }),
  );
  return records.flat();
}

async function rereadRecord(
  path: string,
): Promise<Record<string, unknown> | null> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, REREAD_MS);
  });
  return readRecord(path);
}

async function readRecord(
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    return asRecord(JSON.parse(await readFile(path, 'utf8')) as unknown);
  } catch {
    return null;
  }
}

async function transcriptPath(
  profileDirs: readonly string[],
  sessionId: string,
  cwd: string | null,
): Promise<string | null> {
  for (const dir of profileDirs) {
    const path = await findSessionFile(dir, sessionId, cwd);
    if (path !== null) {
      return path;
    }
  }
  return null;
}

/** How many bytes the conversation's transcript holds now; 0 when it has none yet. */
export async function claudeTranscriptSize(
  profileDirs: readonly string[],
  sessionId: string,
  cwd: string | null,
): Promise<number> {
  const path = await transcriptPath(profileDirs, sessionId, cwd);
  if (path === null) {
    return 0;
  }
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

/**
 * Whether anything but a headless process wrote into the conversation past
 * `from`: a running process never re-reads its transcript, so it does not know
 * what was said there. Every line names the process kind that wrote it, and a
 * quoted `entrypoint` inside a message is escaped, so it never matches.
 */
export async function claudeConversationGrewElsewhere(
  profileDirs: readonly string[],
  sessionId: string,
  cwd: string | null,
  from: number,
): Promise<boolean> {
  const path = await transcriptPath(profileDirs, sessionId, cwd);
  if (path === null) {
    return false;
  }
  try {
    const file = await open(path, 'r');
    try {
      const { size } = await file.stat();
      let position = size < from ? 0 : from;
      let tail = '';
      const chunk = Buffer.allocUnsafe(READ_CHUNK_BYTES);
      while (position < size) {
        const { bytesRead } = await file.read(
          chunk,
          0,
          Math.min(READ_CHUNK_BYTES, size - position),
          position,
        );
        if (bytesRead === 0) {
          break;
        }
        position += bytesRead;
        const text = tail + chunk.toString('latin1', 0, bytesRead);
        for (const [, writer] of text.matchAll(ENTRYPOINT)) {
          if (writer !== CLAUDE_HEADLESS_ENTRYPOINT) {
            return true;
          }
        }
        tail = text.slice(-OVERLAP_CHARS);
      }
      return false;
    } finally {
      await file.close();
    }
  } catch {
    return false;
  }
}
