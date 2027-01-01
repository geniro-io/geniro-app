import {
  type StageProgress,
  StageProgressSchema,
  type TaskStageLine,
} from '../chat.types';
import { readColumn } from './json-util';

export function readRunStageProgress(
  stored: string | null,
): StageProgress | null {
  return readColumn(stored, StageProgressSchema);
}

export function writeRunStageProgress(progress: StageProgress): string {
  return JSON.stringify(progress);
}

export function stageLineOf(progress: StageProgress): TaskStageLine {
  const current = progress.stages.find((s) => s.id === progress.current);
  return {
    title: current?.title ?? null,
    index: progress.position.index,
    total: progress.position.total,
  };
}
