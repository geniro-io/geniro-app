import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';

import {
  HOST_CONTEXT_TAG,
  readHostContext,
  wrapHostContext,
} from '../../../utils/host-context';
import { asArray, asRecord, asString } from '../../../utils/json-util';
import { isPlainSessionId } from '../../../utils/session-id';
import {
  CLAUDE_COMPACT_BOUNDARY_SUBTYPE,
  CLAUDE_SESSION_CONTEXT_SCAN_CHUNK_BYTES,
  CLAUDE_SESSION_CONTEXT_SCAN_MAX_BYTES,
  CLAUDE_SESSION_FILE_SUFFIX,
  CLAUDE_SESSIONS_DIR_NAME,
} from '../claude.const';
import { claudeProjectDirName } from './claude-sessions.utils';

/** A user message's content block carrying text beside the prompt. */
export interface ClaudeTextDocument {
  type: 'document';
  source: { type: 'text'; media_type: 'text/plain'; data: string };
}

export function textDocument(data: string): ClaudeTextDocument {
  return {
    type: 'document',
    source: { type: 'text', media_type: 'text/plain', data },
  };
}

/** The session context as its document block; {@link heldSessionContext} reads it back. */
export function hostContextDocument(context: string): ClaudeTextDocument {
  return textDocument(wrapHostContext('', context));
}

/**
 * The `<host-context>` block a resumed session's conversation still holds: the
 * newest one a user message carried after the transcript's last compaction, or
 * null when a compaction came after it, none was ever sent, or the transcript
 * cannot be read — null re-sends the block, which costs one copy and never
 * loses one.
 *
 * Read from the end, line by line, and only as far as the first answer.
 */
export function heldSessionContext(
  profileDir: string,
  sessionId: string,
  cwd: string,
): string | null {
  if (!isPlainSessionId(sessionId)) {
    return null;
  }
  const path = join(
    profileDir,
    CLAUDE_SESSIONS_DIR_NAME,
    claudeProjectDirName(cwd),
    `${sessionId}${CLAUDE_SESSION_FILE_SUFFIX}`,
  );
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch {
    return null;
  }
  try {
    return scanBackward(fd);
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

function scanBackward(fd: number): string | null {
  let position = fstatSync(fd).size;
  const floor = Math.max(0, position - CLAUDE_SESSION_CONTEXT_SCAN_MAX_BYTES);
  let carry = Buffer.alloc(0);
  while (position > floor) {
    const length = Math.min(
      CLAUDE_SESSION_CONTEXT_SCAN_CHUNK_BYTES,
      position - floor,
    );
    position -= length;
    const chunk = Buffer.alloc(length);
    readSync(fd, chunk, 0, length, position);
    const buffer = Buffer.concat([chunk, carry]);
    let whole = buffer;
    carry = Buffer.alloc(0);
    if (position > floor) {
      // The chunk's first line may start before it: held back for the next read.
      const firstBreak = buffer.indexOf(0x0a);
      if (firstBreak < 0) {
        carry = buffer;
        continue;
      }
      whole = buffer.subarray(firstBreak + 1);
      carry = buffer.subarray(0, firstBreak);
    }
    const lines = whole.toString('utf8').split('\n');
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const verdict = readLine(lines[index]!);
      if (verdict !== undefined) {
        return verdict;
      }
    }
  }
  return null;
}

/** null: a compaction is the newest fact; a string: the held block; undefined: neither. */
function readLine(line: string): string | null | undefined {
  const isBoundary = line.includes(CLAUDE_COMPACT_BOUNDARY_SUBTYPE);
  if (!isBoundary && !line.includes(`<${HOST_CONTEXT_TAG}>`)) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined;
  }
  const record = asRecord(parsed);
  if (!record) {
    return undefined;
  }
  if (
    asString(record.type) === 'system' &&
    asString(record.subtype) === CLAUDE_COMPACT_BOUNDARY_SUBTYPE
  ) {
    return null;
  }
  if (asString(record.type) !== 'user') {
    return undefined;
  }
  const text = userText(asRecord(record.message)?.content);
  const held = text === null ? null : readHostContext(text);
  return held ?? undefined;
}

function userText(content: unknown): string | null {
  if (typeof content === 'string') {
    return content;
  }
  const texts = asArray(content).flatMap((block) => {
    const record = asRecord(block);
    const type = record ? asString(record.type) : null;
    if (type === 'text') {
      return [asString(record!.text) ?? ''];
    }
    const source = type === 'document' ? asRecord(record!.source) : null;
    return source && asString(source.type) === 'text'
      ? [asString(source.data) ?? '']
      : [];
  });
  return texts.length === 0 ? null : texts.join('\n');
}
