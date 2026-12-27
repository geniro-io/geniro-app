import { Injectable, Logger } from '@nestjs/common';

import type {
  ManagedCommandOptions,
  ManagedCommandResult,
} from '../../agents/utils/managed-command';
import { maskedTail, SECRET_MARGIN } from '../../agents/utils/masked-tail';
import { redactSecrets } from '../../diagnostics/utils/redact';
import { PluginPlaceDao } from '../dao/plugin-place.dao';
import { PluginRecordDao } from '../dao/plugin-record.dao';
import type { PluginRecord } from '../entity/plugin-record.entity';
import {
  type ApprovedPlugin,
  type Plugin,
  PLUGIN_BUTTON_OUTPUT_TAIL_MAX,
  PLUGIN_ERROR_TEXT_MAX,
  PLUGIN_NOT_JSON_HEAD,
  PLUGIN_RESULT_MAX_CHARS,
  type PluginButtonFile,
  type PluginLastRun,
  type PluginNotice,
  type PluginPress,
} from '../plugins.types';
import { readStepFiles } from '../utils/plugin-agent';
import { pluginCheckButton } from '../utils/plugin-file';
import { recordData, withPluginRunFiles } from '../utils/plugin-run-files';
import {
  type PluginRecordChange,
  readSavedRecords,
} from '../utils/plugin-saved-records';
import { PluginEventBus } from './plugin-events.bus';
import { PluginInstallsService } from './plugin-installs.service';
import { PluginMessagesService } from './plugin-messages.service';
import { PluginStepsService, waitsForUser } from './plugin-steps.service';
import { PluginStoreService } from './plugin-store.service';

export type PressOutcome = Pick<
  PluginPress,
  'exitCode' | 'outputTail' | 'error'
>;

/** Failures in a row after which a schedule stops in a place. */
export const PLUGIN_FAILURES_MAX = 3;

const MOVED_ON = 'Not saved: the plugin changed while it ran';

export interface ButtonRunInput {
  slug: string;
  plugin: Plugin;
  approved: ApprovedPlugin;
  button: PluginButtonFile;
  /** The project the run is for; '' for what every place shares. */
  projectId: string;
  /** The values the button takes from the row or the data it was pressed on. */
  env: Record<string, string>;
  by: PluginLastRun['by'];
  /** Runs one shell line from the approved copy in the run's place. */
  command: (
    options: Pick<ManagedCommandOptions, 'env' | 'maxOutputChars'> & {
      line: string;
      timeoutMs: number;
    },
  ) => Promise<ManagedCommandResult>;
}

interface RunEnd extends PressOutcome {
  state: Exclude<PluginLastRun['state'], 'running'>;
  /** Why nothing came of it, for the block. */
  reason: string | null;
  /** The user alone can end what stopped it, so it is no failure of the plugin's. */
  waits: boolean;
  /** What the user is told of in the manager's chat. */
  notices: PluginNotice[];
}

const cut = (text: string): string => {
  const clean = redactSecrets(text);
  return clean.length > PLUGIN_ERROR_TEXT_MAX
    ? `${clean.slice(0, PLUGIN_ERROR_TEXT_MAX)}…`
    : clean;
};

const failure = (
  error: string,
  { exitCode = null, outputTail = '' }: Partial<PressOutcome> = {},
): RunEnd => ({
  exitCode,
  outputTail,
  error: cut(error),
  state: 'failed',
  reason: cut(error),
  waits: false,
  notices: [],
});

/**
 * One press of a plugin's button, whoever pressed it: its agent steps, then its
 * command, then what the command left to keep and the message it wrote. Only a
 * run that ended well keeps or writes anything, and only while the version it
 * began on is still the approved one.
 */
@Injectable()
export class PluginButtonRunService {
  private readonly logger = new Logger(PluginButtonRunService.name);

  constructor(
    private readonly store: PluginStoreService,
    private readonly installs: PluginInstallsService,
    private readonly records: PluginRecordDao,
    private readonly places: PluginPlaceDao,
    private readonly steps: PluginStepsService,
    private readonly messages: PluginMessagesService,
    private readonly events: PluginEventBus,
  ) {}

  async run(input: ButtonRunInput): Promise<PressOutcome> {
    const { slug, plugin, button, projectId, by } = input;
    const pluginId = await this.installs.idOf(slug, plugin.name);
    const isCheck = pluginCheckButton(plugin)?.id === button.id;
    const startedAt = new Date().toISOString();
    if (isCheck) {
      await this.keepRun(slug, pluginId, projectId, {
        startedAt,
        finishedAt: null,
        by,
        state: 'running',
        reason: null,
      });
    }
    let end = failure('Geniro could not run it');
    try {
      end = await this.toEnd(input, pluginId);
    } finally {
      if (isCheck) {
        await this.settle(input, pluginId, startedAt, end);
      }
    }
    return {
      exitCode: end.exitCode,
      outputTail: end.outputTail,
      error: end.error,
    };
  }

  /** How a check went, kept for its block; a schedule stops after several failures in a row. */
  async settle(
    {
      slug,
      plugin,
      projectId,
      by,
    }: Pick<ButtonRunInput, 'slug' | 'plugin' | 'projectId' | 'by'>,
    pluginId: string,
    startedAt: string,
    end: Pick<RunEnd, 'state' | 'reason' | 'waits' | 'notices'>,
  ): Promise<void> {
    const before = await this.places.read(pluginId, projectId);
    const failures =
      end.state !== 'failed'
        ? 0
        : by === 'schedule' && !end.waits
          ? before.failures + 1
          : before.failures;
    const pausing = before.pausedAt === null && failures >= PLUGIN_FAILURES_MAX;
    await this.places.write(pluginId, projectId, {
      failures,
      pausedAt: pausing
        ? new Date()
        : end.state === 'failed' || end.state === 'skipped'
          ? before.pausedAt
          : null,
    });
    await this.keepRun(slug, pluginId, projectId, {
      startedAt,
      finishedAt: new Date().toISOString(),
      by,
      state: end.state,
      reason: end.reason,
    });
    if (plugin.message === undefined) {
      return;
    }
    await this.messages.tell(
      { pluginId, slug, name: plugin.name, projectId },
      pausing
        ? [
            {
              text: `${plugin.name} paused itself after ${PLUGIN_FAILURES_MAX} failed runs in a row: ${end.reason ?? ''}`,
              action: 'plugin',
            },
          ]
        : end.notices,
      { quiet: end.state === 'sent', settled: end.state !== 'failed' },
    );
  }

  private async toEnd(
    input: ButtonRunInput,
    pluginId: string,
  ): Promise<RunEnd> {
    const { slug, plugin, approved, button, projectId } = input;
    const kept = await this.records.listFor(pluginId, projectId, new Date());
    const answered = await this.answers(input, kept);
    if ('end' in answered) {
      return answered.end;
    }
    const { results, notices } = answered;
    const isMessage = plugin.message?.from === button.id;
    const ran =
      button.command === undefined
        ? {
            outcome: { exitCode: null, outputTail: '', error: null },
            data: (Object.values(results)[0] as { data: unknown }).data,
            changes: [],
          }
        : await this.ranCommand(input, button.command, {
            kept,
            results,
            speaks: isMessage
              ? 'must'
              : button.agent === undefined
                ? 'no'
                : 'may',
          });
    if ('end' in ran) {
      return ran.end;
    }
    const { outcome, data, changes } = ran;
    const wrong = isMessage
      ? await this.messages.problemOf(plugin.message!, data)
      : null;
    if (wrong !== null) {
      return failure(wrong, outcome);
    }
    if (!(await this.stands(slug, approved))) {
      return failure(MOVED_ON, outcome);
    }
    if (changes.length > 0) {
      const over = await this.records.apply(
        pluginId,
        projectId,
        changes,
        new Date(),
      );
      if (over !== null) {
        return failure(`Nothing was saved: ${over}`, outcome);
      }
    }
    const done: RunEnd = {
      ...outcome,
      state: 'done',
      reason: null,
      waits: false,
      notices,
    };
    if (!isMessage) {
      return done;
    }
    const sent = await this.messages.deliver({
      pluginId,
      slug,
      name: plugin.name,
      projectId,
      message: plugin.message!,
      data,
      notices,
    });
    return { ...done, ...sent };
  }

  /** The button's agent steps, one after another. With none answered the run ends here. */
  private async answers(
    { slug, approved, button }: ButtonRunInput,
    kept: readonly PluginRecord[],
  ): Promise<
    | { results: Record<string, unknown>; notices: PluginNotice[] }
    | { end: RunEnd }
  > {
    const results: Record<string, unknown> = {};
    const notices: PluginNotice[] = [];
    const steps = button.agent ?? [];
    const snapshot =
      steps.length === 0 ? null : await this.store.toolsOf(slug, approved.hash);
    let waiting = 0;
    let answered = 0;
    for (const step of steps) {
      if (!(await this.stands(slug, approved))) {
        return { end: failure(MOVED_ON) };
      }
      const files = readStepFiles(approved.files, step);
      const outcome = files.ok
        ? await this.steps.run({
            slug,
            buttonId: button.id,
            step,
            files,
            snapshot,
            records: kept
              .filter(({ key }) =>
                (step.records ?? []).some((prefix) => key.startsWith(prefix)),
              )
              .map(recordData),
          })
        : { error: 'failed' as const, detail: files.error, action: null };
      results[step.id] = outcome;
      if ('error' in outcome) {
        notices.push({ text: cut(outcome.detail), action: outcome.action });
        waiting += waitsForUser(outcome.error) ? 1 : 0;
      } else {
        answered += 1;
      }
    }
    return steps.length > 0 && answered === 0
      ? {
          end: {
            ...failure(notices.map(({ text }) => text).join('. ')),
            waits: waiting === steps.length,
            notices: waiting === 0 ? [] : notices,
          },
        }
      : { results, notices };
  }

  private async ranCommand(
    { button, env, command }: ButtonRunInput,
    line: string,
    {
      kept,
      results,
      speaks,
    }: {
      kept: readonly PluginRecord[];
      results: Record<string, unknown>;
      /** Whether its stdout is the run's result, not only words for the user. */
      speaks: 'must' | 'may' | 'no';
    },
  ): Promise<
    | { outcome: PressOutcome; data: unknown; changes: PluginRecordChange[] }
    | { end: RunEnd }
  > {
    return withPluginRunFiles(
      {
        records: kept,
        saves: true,
        ...(button.agent === undefined ? {} : { results }),
      },
      async (files) => {
        const result = await command({
          line,
          env: { ...env, ...files.env },
          timeoutMs: button.timeout_minutes * 60_000,
          maxOutputChars:
            speaks !== 'no'
              ? PLUGIN_RESULT_MAX_CHARS + SECRET_MARGIN
              : PLUGIN_BUTTON_OUTPUT_TAIL_MAX + SECRET_MARGIN,
        });
        const outcome = {
          exitCode: result.timedOut ? null : result.code,
          outputTail: maskedTail(
            result.output ?? '',
            PLUGIN_BUTTON_OUTPUT_TAIL_MAX,
          ),
          error: null,
        };
        const error =
          result.spawnError !== undefined
            ? `could not start: ${result.spawnError}`
            : result.timedOut
              ? `timed out after ${button.timeout_minutes} min`
              : result.code === null
                ? 'killed by a signal'
                : result.code !== 0
                  ? `exit ${result.code}`
                  : null;
        if (error !== null) {
          return { end: failure(error, outcome) };
        }
        const printed =
          speaks === 'no' || (speaks === 'may' && result.stdout.trim() === '')
            ? { data: null }
            : printedData(result.stdout);
        if ('error' in printed) {
          return { end: failure(printed.error, outcome) };
        }
        const saved = await files.saved().catch(() => ({ ok: false }) as const);
        const read = saved.ok
          ? readSavedRecords(saved.text, new Date())
          : ({ ok: false, error: 'the save file does not read' } as const);
        return read.ok
          ? { outcome, data: printed.data, changes: read.changes }
          : { end: failure(`Nothing was saved: ${read.error}`, outcome) };
      },
    );
  }

  /** Whether the version a run began on may still write: approved, switched on, the same. */
  private async stands(
    slug: string,
    { contentHash }: ApprovedPlugin,
  ): Promise<boolean> {
    const stored = await this.store.get(slug);
    return (
      stored?.state === 'approved' &&
      stored.plugin?.enabled === true &&
      stored.approved?.contentHash === contentHash
    );
  }

  private async keepRun(
    slug: string,
    pluginId: string,
    projectId: string,
    run: PluginLastRun,
  ): Promise<void> {
    try {
      await this.places.write(pluginId, projectId, {
        lastRun: JSON.stringify(run),
      });
      this.events.publish({ slug });
    } catch (error) {
      this.logger.error(
        `the last run of plugin ${slug} was not kept: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function printedData(stdout: string): { data: unknown } | { error: string } {
  if (stdout.length > PLUGIN_RESULT_MAX_CHARS) {
    return {
      error: `the command printed more than ${PLUGIN_RESULT_MAX_CHARS / 1024} KB`,
    };
  }
  try {
    return { data: JSON.parse(stdout) as unknown };
  } catch {
    return {
      error: `the command did not print JSON: ${stdout.slice(0, PLUGIN_NOT_JSON_HEAD)}`,
    };
  }
}
