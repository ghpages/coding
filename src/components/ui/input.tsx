import * as React from 'react';
import { cn } from '@/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-[28px] w-full rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2.5 text-[12.5px] text-[var(--fg-default)] placeholder:text-[var(--fg-subtle)] transition-colors focus-visible:border-[var(--ring)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-[-1px] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export { Input };
