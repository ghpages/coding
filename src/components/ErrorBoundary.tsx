import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('coding-pages ErrorBoundary caught:', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[var(--bg-canvas-default)] p-6 text-[var(--fg-default)]">
        <div className="w-full max-w-[440px] rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-4 py-3 text-[13px] font-semibold">
            <ShieldAlert className="h-4 w-4 text-[var(--danger-fg)]" aria-hidden="true" />
            <span>Something went wrong</span>
          </div>
          <div className="space-y-3 p-4 text-[12.5px] text-[var(--fg-muted)]">
            <p className="m-0 leading-relaxed">
              The editor hit an unexpected error. Your room data remains safely stored in local
              IndexedDB.
            </p>
            <pre className="m-0 max-h-[120px] overflow-auto rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-2.5 font-mono text-[11.5px] text-[var(--danger-fg)] whitespace-pre-wrap break-words">
              {this.state.errorMessage}
            </pre>
            <Button variant="default" onClick={() => window.location.reload()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reload workspace</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
