import { MinuteContext, useMinuteClock } from '../chats/use-minute-clock';
import { createLiveValue } from '../components/live-value';

const NOT_TYPING = createLiveValue('');

/** A screen whose minute moves and which redraws nothing else, as the compiler leaves one. */
export function MinuteScreen({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <MinuteContext.Provider value={useMinuteClock(true, NOT_TYPING)}>
      {children}
    </MinuteContext.Provider>
  );
}
