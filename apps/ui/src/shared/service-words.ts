const SERVICE = "Geniro's background service";

export const SERVICE_UNREACHABLE = `${SERVICE} isn't answering. It usually comes back by itself; try again in a moment.`;

/** A read that got no answer in time: nothing was changed. */
export const SERVICE_SLOW = `${SERVICE} didn't answer in time. Try again in a moment.`;

/** A write that got no answer in time: it may have landed. */
export const SERVICE_SLOW_AFTER_WRITE = `${SERVICE} didn't answer in time, so it may still have happened. Try again in a moment.`;
