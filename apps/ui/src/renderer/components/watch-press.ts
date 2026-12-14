export interface PressWatch {
  held(): boolean;
  stop(): void;
}

export function watchPress(onReleased: () => void): PressWatch {
  let held = false;
  let release: ReturnType<typeof setTimeout> | undefined;
  const press = (): void => {
    held = true;
  };
  // The click follows its mouseup in the same task, so a zero timeout runs once
  // the tap has landed.
  const lift = (): void => {
    clearTimeout(release);
    release = setTimeout(() => {
      held = false;
      onReleased();
    }, 0);
  };
  document.addEventListener('mousedown', press, true);
  document.addEventListener('mouseup', lift, true);
  return {
    held: () => held,
    stop: () => {
      clearTimeout(release);
      document.removeEventListener('mousedown', press, true);
      document.removeEventListener('mouseup', lift, true);
    },
  };
}
