import { TriangleAlert } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { isStaleBundleError, reloadForNewBundle } from '../stale-bundle';
import { FailureScreen } from './failure-screen';

/**
 * What the crashed screen shows, and what Copy details copies: the error's
 * stack, which starts with its message. An error whose stack does not carry
 * its message gets the message in front of it.
 */
export function errorDetails(error: Error): string {
  const stack = error.stack ?? '';
  if (stack.includes(error.message)) {
    return stack;
  }
  return [error.message, stack].filter((part) => part !== '').join('\n');
}

/**
 * A rendering crash anywhere below must surface the error and a way back,
 * never a silently blank window (React unmounts the whole tree when an error
 * escapes uncaught). One stands at the root, one around the sections, so a
 * broken section keeps the navigation. Class component by necessity: React has
 * no hook equivalent of componentDidCatch.
 */
export class ErrorBoundary extends Component<
  {
    children: ReactNode;
    /** Another value than the crashed render's draws the children again. */
    resetKey?: string;
    /** Test seam only — how a stale bundle is reloaded. */
    reload?: () => void;
  },
  { error: Error | null; reloadRefused: boolean }
> {
  state: { error: Error | null; reloadRefused: boolean } = {
    error: null,
    reloadRefused: false,
  };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('renderer crashed:', error, info.componentStack);
    if (
      isStaleBundleError(error) &&
      !reloadForNewBundle(this.props.reload ?? (() => window.location.reload()))
    ) {
      this.setState({ reloadRefused: true });
    }
  }

  componentDidUpdate(previous: { resetKey?: string }): void {
    if (
      this.state.error !== null &&
      previous.resetKey !== this.props.resetKey
    ) {
      this.setState({ error: null, reloadRefused: false });
    }
  }

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }
    if (isStaleBundleError(this.state.error) && !this.state.reloadRefused) {
      return (
        <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
          Loading the updated app…
        </div>
      );
    }
    return (
      <FailureScreen
        icon={TriangleAlert}
        title="This page broke"
        text="Your chats and agents keep working."
        details={errorDetails(this.state.error)}
        action="Reload"
        onAction={() => window.location.reload()}
      />
    );
  }
}
