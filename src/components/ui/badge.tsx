import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[16px] whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default:
          'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--fg-muted)]',
        counter:
          'border-transparent bg-[var(--border-subtle)] text-[var(--fg-default)] px-1.5 min-w-[20px] justify-center font-semibold tabular-nums',
        accent:
          'border-[var(--accent-muted)] bg-[var(--accent-subtle)] text-[var(--accent-fg)]',
        success:
          'border-[var(--success-muted)] bg-[var(--success-subtle)] text-[var(--success-fg)]',
        attention:
          'border-[var(--attention-muted)] bg-[var(--attention-subtle)] text-[var(--attention-fg)]',
        danger:
          'border-[var(--danger-muted)] bg-[var(--danger-subtle)] text-[var(--danger-fg)]',
        done:
          'border-transparent bg-[var(--done-subtle)] text-[var(--done-fg)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
