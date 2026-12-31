import { stat } from 'node:fs/promises';

import { Injectable, Optional } from '@nestjs/common';

import { CodeAccountService } from '../../../agents/services/code-account.service';
import { CommitAttributionService } from '../../../agents/services/commit-attribution.service';
import { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { ProcessRegistry } from '../../../agents/services/process-registry';
import { currentRunOwner } from '../../../agents/services/run-process-attribution.service';
import {
  COMMAND_SHELL,
  COMMAND_SHELL_TEXT,
  commandShellLine,
} from '../../../agents/utils/command-shell';
import { runManagedCommand } from '../../../agents/utils/managed-command';
import { runTagEnv } from '../../../agents/utils/run-process-scan';
import {
  readCommandLine,
  unquoted,
} from '../../../agents/utils/script-action-policy';
import { askedPath, readablePath } from '../files/readable-path';
import {
  type PreparedScriptCall,
  type ScriptCallOutcome,
  type ScriptCapability,
  type ScriptCapabilityCaller,
  ScriptCapabilityError,
  type ScriptCapabilityFunction,
} from '../script-capability';

export const SHELL_DEFAULT_TIMEOUT_MS = 2 * 60 * 1000;
export const SHELL_MAX_TIMEOUT_MS = 10 * 60 * 1000;
/** Per stream: what a command prints past it is cut, as the CLI's own shell tool cuts it. */
export const SHELL_OUTPUT_CHARS = 64 * 1024;

const SHELL_INSTRUCTIONS = `\`sh\` runs one-shot shell commands in this chat's folder: \`sh.run(command, {cwd?, timeoutMs?})\` resolves with the exit code and output once the command ends, so several commands and the logic between them are one script. It runs under ${COMMAND_SHELL_TEXT}. Each command is held to this chat's approval mode, your CLI's own permission rules and its hooks, as your own shell tool is: a refused one throws, one that needs the user waits on their card. A command runs ${SHELL_DEFAULT_TIMEOUT_MS / 60000} minutes at most unless \`timeoutMs\` says otherwise (up to ${SHELL_MAX_TIMEOUT_MS / 60000}), whatever the script's own limit. What the command starts in its own process group ends with it; a program that detaches itself (\`setsid\`, a daemon that forks away) leaves that group, and Geniro does not stop it, as your CLI's own shell tool does not. So never start a server, a daemon or a watcher through \`sh.run\`: run it with your own shell tool or \`geniro.monitor\`, and an interactive command with your own shell tool.`;

export interface ShellRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
}

/** A command stopped before it ended may have done part of its work. */
function outcomeOfRun(value: unknown): ScriptCallOutcome {
  const { exitCode, timedOut } = value as ShellRunResult;
  if (timedOut || exitCode === null) {
    return 'unknown';
  }
  return exitCode === 0 ? 'done' : 'failed';
}

function commandArg(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ScriptCapabilityError(
      'sh.run takes the command line as a string',
    );
  }
  if (value.includes('\u0000')) {
    throw new ScriptCapabilityError('sh.run refuses a command holding a NUL');
  }
  return value;
}

/**
 * Whether a command sends work to the background, which outlives a one-shot
 * run — on its own line or one it runs (`sh -c`, `eval`, a substitution).
 */
export function backgroundsWork(command: string): boolean {
  return [command, ...readCommandLine(command).lines].some(sendsToBackground);
}

function sendsToBackground(line: string): boolean {
  const text = unquoted(line);
  return (
    /(^|[^&<>|])&(?![&>])/.test(text) ||
    /(^|[\s;|&(])(nohup|setsid|disown)(\s|$)/.test(text)
  );
}

function optionsArg(value: unknown): { cwd?: string; timeoutMs?: number } {
  if (value === undefined) {
    return {};
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ScriptCapabilityError("sh.run's options are an object");
  }
  const options = value as Record<string, unknown>;
  for (const key of Object.keys(options)) {
    if (key !== 'cwd' && key !== 'timeoutMs') {
      throw new ScriptCapabilityError(
        `sh.run takes no option \`${key}\`; it takes \`cwd\` and \`timeoutMs\``,
      );
    }
  }
  const { cwd, timeoutMs } = options;
  if (cwd !== undefined && (typeof cwd !== 'string' || cwd === '')) {
    throw new ScriptCapabilityError("sh.run's cwd is a folder path");
  }
  if (
    timeoutMs !== undefined &&
    (typeof timeoutMs !== 'number' ||
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > SHELL_MAX_TIMEOUT_MS)
  ) {
    throw new ScriptCapabilityError(
      `sh.run's timeoutMs is a whole number of milliseconds up to ${SHELL_MAX_TIMEOUT_MS}`,
    );
  }
  return {
    ...(cwd === undefined ? {} : { cwd }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

/**
 * The script's `sh` namespace: one-shot shell commands the daemon runs
 * itself — a detached process group in the ProcessRegistry and the child
 * journal, with `buildChildEnv`'s env and the run's tag — each held, before
 * it runs, to the run's approval mode, the CLI's own permission rules and
 * hooks (`CodeModeService`). Offered in code mode when its switch,
 * `codeModeBridges.shell`, is on.
 */
@Injectable()
export class ShellCapability implements ScriptCapability {
  readonly namespace = 'sh';
  readonly functions: ReadonlyMap<string, ScriptCapabilityFunction>;

  constructor(
    private readonly mode: GeniroToolsModeService,
    private readonly processes: ProcessRegistry,
    @Optional() private readonly commits?: CommitAttributionService,
    @Optional() private readonly codeAccounts?: CodeAccountService,
  ) {
    this.functions = new Map([['run', this.run()]]);
  }

  instructions(): string {
    return SHELL_INSTRUCTIONS;
  }

  offered(caller?: ScriptCapabilityCaller): boolean {
    return this.mode.bridgesOf(caller?.runId).shell;
  }

  private run(): ScriptCapabilityFunction {
    return {
      signature:
        'sh.run(command: string, options?: {cwd?: string; timeoutMs?: number}): Promise<{exitCode: number | null; stdout: string; stderr: string; truncated: boolean; timedOut: boolean}>',
      summary: `runs a shell command in the chat's folder (or \`cwd\`) and resolves with its exit code and output once it ends.`,
      description: `A non-zero exit resolves too: read \`exitCode\`. \`exitCode\` is null when the command was stopped — \`timedOut\` says it ran past \`timeoutMs\` (${SHELL_DEFAULT_TIMEOUT_MS / 1000} s when not given, at most ${SHELL_MAX_TIMEOUT_MS / 1000} s). Each stream keeps its first ${SHELL_OUTPUT_CHARS / 1024} KB; \`truncated\` says more was printed. \`cwd\` is a folder this chat may use. A command that sends work to the background (\`&\`, \`nohup\`, \`setsid\`) is refused. What it starts in its process group ends with it; a program that detaches itself is not stopped, so never start a server or a daemon with it. Throws when the command is refused — by the approval mode, your CLI's rules or hooks, or the user.`,
      prepare: (args, folder): PreparedScriptCall => {
        const command = commandArg(args[0]);
        if (backgroundsWork(command)) {
          throw new ScriptCapabilityError(
            'sh.run runs a command to its end and does not send one to the background; run a server or watcher with your own shell tool or geniro.monitor',
          );
        }
        const options = optionsArg(args[1]);
        const cwd = askedPath(options.cwd ?? '.', folder);
        const timeoutMs = options.timeoutMs ?? SHELL_DEFAULT_TIMEOUT_MS;
        return {
          row: {
            name: 'Bash',
            input: {
              command,
              ...(options.cwd === undefined ? {} : { cwd }),
              ...(options.timeoutMs === undefined
                ? {}
                : { timeout: options.timeoutMs }),
            },
          },
          action: { class: 'command', command, cwd },
          run: async (scope) => {
            const real = await readablePath(cwd, await scope.roots(), 'use');
            if (!(await stat(real)).isDirectory()) {
              throw new ScriptCapabilityError(
                `${options.cwd ?? '.'} is a file; sh.run's cwd is a folder`,
              );
            }
            const result = await runManagedCommand({
              label: 'code-mode:sh',
              command: COMMAND_SHELL,
              args: ['-c', commandShellLine(command)],
              timeoutMs,
              processes: this.processes,
              cwd: real,
              env: {
                ...(await this.commits?.envForRun(
                  scope.runId,
                  scope.memberId ?? null,
                )),
                ...(await this.codeAccounts?.envOfTurn(
                  scope.runId,
                  scope.caller,
                )),
                ...runTagEnv(scope.runId, currentRunOwner()),
              },
              signal: scope.signal,
              endGroupOnExit: true,
              maxOutputChars: SHELL_OUTPUT_CHARS + 1,
            });
            if (result.spawnError !== undefined) {
              throw new ScriptCapabilityError(
                `sh.run could not start the command: ${result.spawnError}`,
              );
            }
            try {
              scope.charge(
                Buffer.byteLength(result.stdout) +
                  Buffer.byteLength(result.stderr),
              );
            } catch (err) {
              throw new ScriptCapabilityError(
                err instanceof Error ? err.message : String(err),
                'unknown',
              );
            }
            return {
              exitCode: result.code,
              stdout: result.stdout,
              stderr: result.stderr,
              truncated:
                result.stdout.length >= SHELL_OUTPUT_CHARS ||
                result.stderr.length >= SHELL_OUTPUT_CHARS,
              timedOut: result.timedOut,
            } satisfies ShellRunResult;
          },
          outcomeOf: outcomeOfRun,
        };
      },
    };
  }
}
