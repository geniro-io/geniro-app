import { RotateCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { isStaleBundleError, reloadForNewBundle } from '../stale-bundle';
import { CopyButton } from './copy-button';
import { ErrorDetails } from './error-details';
import { Button } from './ui/button';
import { Row } from './ui/row';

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
 * Root error boundary — a rendering crash anywhere below must surface the
 * error and a way back, never a silently blank window (React unmounts the
 * whole tree when an error escapes uncaught). Class component by necessity:
 * React has no hook equivalent of componentDidCatch.
 */
export class ErrorBoundary extends Component<
  {
    children: ReactNode;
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
    const details = errorDetails(this.state.error);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-[16px] p-[32px] text-center">
        <p className="text-sm font-semibold">Something went wrong.</p>
        <ErrorDetails text={details} className="w-full max-w-[540px]" />
        <Row gap={2}>
          <Button
            type="button"
            className="gap-1.5"
            onClick={() => window.location.reload()}>
            <RotateCw aria-hidden="true" className="size-[12px]" />
            Reload
          </Button>
          <CopyButton text={details} label="Copy details" showLabel />
        </Row>
      </div>
    );
  }
}
