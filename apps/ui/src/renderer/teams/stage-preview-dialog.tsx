import { Dialog } from '../components/ui/dialog';
import { StageJourney } from './stage-journey';

/** The stages drawn as the path a run walks, forks and all; a press on one opens it. */
export function StagePreviewDialog({
  open,
  stages,
  members,
  triggerMemberId,
  warningStageIds,
  errorStageIds,
  onOpenStage,
  onAddStage,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
} & React.ComponentProps<typeof StageJourney>): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Preview graph"
      className="max-w-[560px]">
      <StageJourney
        stages={stages}
        members={members}
        triggerMemberId={triggerMemberId}
        warningStageIds={warningStageIds}
        errorStageIds={errorStageIds}
        onOpenStage={onOpenStage}
        onAddStage={onAddStage}
      />
    </Dialog>
  );
}
