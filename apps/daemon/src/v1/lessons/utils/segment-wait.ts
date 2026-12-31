import { resolve } from 'node:path';

import { z } from 'zod';

import type { ConfigDirPinService } from '../../agents/services/config-dir-pin.service';
import {
  BACKGROUND_JOB_STEPS,
  BackgroundHoldSchema,
  type BackgroundModelChoice,
  BackgroundModelChoiceSchema,
} from '../../background-jobs/background-jobs.types';
import {
  type BackgroundAccountsService,
  HOLD_RETRY_MS,
} from '../../background-jobs/services/background-accounts.service';
import type { Run } from '../../runs/entity/run.entity';
import type { LessonSegment } from '../entity/lesson-segment.entity';

const SegmentWaitSchema = z.object({
  hold: BackgroundHoldSchema,
  model: z.string().nullable(),
});
export type SegmentWait = z.infer<typeof SegmentWaitSchema>;

const SegmentRunsOnSchema = z.object({
  step: z.enum(BACKGROUND_JOB_STEPS),
  choice: BackgroundModelChoiceSchema,
});
export type SegmentRunsOn = z.infer<typeof SegmentRunsOnSchema>;

/** What a stretch waits for; null once nothing holds it back or it was put back by a press. */
export function waitOf(
  segment: Pick<LessonSegment, 'waitsFor' | 'leaseUntil'>,
): SegmentWait | null {
  return segment.leaseUntil === null
    ? null
    : read(SegmentWaitSchema, segment.waitsFor);
}

/** The account a hidden chat was refused for, by what its CLI said; null when it failed for another reason. */
export function refusedWaitOf(
  accounts: Pick<BackgroundAccountsService, 'readRefusal'>,
  pins: Pick<ConfigDirPinService, 'forRun'>,
  run: Pick<Run, 'agentKind' | 'configDir' | 'cwd' | 'model'>,
  reason: string,
): SegmentWait | null {
  const { agentKind, cwd, model } = run;
  if (agentKind === null) {
    return null;
  }
  const pinned = pins.forRun(agentKind, cwd)?.effective ?? null;
  const hold = accounts.readRefusal(
    {
      agentKind,
      configDir: pinned === null ? run.configDir : resolve(cwd ?? '/', pinned),
    },
    model,
    reason,
  );
  return hold === null ? null : { hold, model };
}

/** What the user picked for this step of the stretch, or null. */
export function pickedFor(
  segment: Pick<LessonSegment, 'runsOn'> | null,
  step: SegmentRunsOn['step'],
): BackgroundModelChoice | null {
  const picked = read(SegmentRunsOnSchema, segment?.runsOn ?? null);
  return picked?.step === step ? picked.choice : null;
}

/** A check that waits for its account, or was put back by a press; one being started for the first time is not. */
export function isCheckPending(
  segment: Pick<LessonSegment, 'status' | 'waitsFor'>,
): boolean {
  return segment.status === 'checking' && segment.waitsFor !== null;
}

/** The fields that make a stretch wait: until the named reset, else for an hour at a time. */
export function waitFields(
  wait: SegmentWait,
): Pick<LessonSegment, 'waitsFor' | 'leaseUntil'> {
  return {
    waitsFor: JSON.stringify(wait),
    leaseUntil:
      wait.hold.resetsAt === null
        ? new Date(Date.now() + HOLD_RETRY_MS)
        : new Date(wait.hold.resetsAt),
  };
}

function read<T>(schema: z.ZodType<T>, json: string | null): T | null {
  if (json === null) {
    return null;
  }
  return schema.safeParse(JSON.parse(json)).data ?? null;
}
