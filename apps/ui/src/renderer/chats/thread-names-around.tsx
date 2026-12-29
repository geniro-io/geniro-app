import { useLatestCallback } from '../components/use-latest-callback';
import {
  type NamesAround,
  NamesAroundContext,
} from '../dictation/names-around';
import { useThreadIdentity } from './thread-title';

/** A field drawn outside its thread stands among that thread's names, as far as this view knows them. */
export function ThreadNamesAround({
  runId,
  children,
}: {
  runId: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const identity = useThreadIdentity(runId);
  const names = useLatestCallback(
    (): NamesAround => ({ project: identity?.project }),
    [],
  );
  return <NamesAroundContext value={names}>{children}</NamesAroundContext>;
}
