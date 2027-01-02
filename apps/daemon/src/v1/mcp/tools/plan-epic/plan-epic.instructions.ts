import {
  HOST_PLAN_EPIC_TOOL,
  HOST_PLAN_TOOL,
} from '../../../agents/chat.types';
import { EPIC_OPEN_TASKS_MAX } from '../../../tasks/epics.types';

export function planEpicInstructions(): string {
  return (
    `Propose the plan of an initiative (type \`epic\`) on the task board, or a change of it, for the user to approve: which tasks it is made of, their types, what each waits for, and the conditions the whole is done by. It creates nothing: the cards appear, in order, once the user approves, and start only when the user starts them. Use it when you are asked to plan an initiative, and when work on one of its tasks shows that it needs another task, one less or another order. Read the initiative with \`get_task\` first: \`base_revision\` is the approved revision it names, and a plan made from an older one is refused PLAN_CHANGED. ` +
    `\`tasks\` is the WHOLE initiative as it should become, at most ${EPIC_OPEN_TASKS_MAX} open tasks: name each task you keep by its key, and an open one you leave out is canceled on approval; one already started cannot be left out. A newer proposal replaces one the user has not answered. Do NOT use it for a single card outside an initiative (create_task), or to show the user a plan of your own work (${HOST_PLAN_TOOL}). When the user asks for a particular card to go into an initiative or out of it, that is the \`epic\` of create_task and update_task, with no plan.`
  );
}
