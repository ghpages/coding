import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] text-[12.5px] font-medium leading-none transition-colors duration-150 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--success-emphasis)] text-[var(--fg-on-emphasis)] border border-black/15 dark:border-white/10 shadow-[var(--shadow-control)] hover:bg-[var(--success-emphasis-hover)] active:brightness-95 font-semibold',
        accent:
          'bg-[var(--accent-emphasis)] text-[var(--fg-on-emphasis)] border border-black/15 dark:border-white/10 shadow-[var(--shadow-control)] hover:bg-[var(--accent-emphasis-hover)] active:brightness-95 font-semibold',
        default:
          'bg-[var(--control-bg)] text-[var(--fg-default)] border border-[var(--control-border)] shadow-[var(--shadow-control)] hover:bg-[var(--control-bg-hover)] hover:border-[var(--border-default)] active:bg-[var(--control-bg-active)]',
        destructive:
          'bg-[var(--danger-emphasis)] text-[var(--fg-on-emphasis)] border border-black/15 dark:border-white/10 shadow-[var(--shadow-control)] hover:bg-[var(--danger-emphasis-hover)] font-semibold',
        ghost:
          'bg-transparent text-[var(--fg-muted)] border border-transparent hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] active:bg-[var(--control-bg-active)]',
        toggle:
          'bg-[var(--control-bg)] text-[var(--fg-muted)] border border-[var(--control-border)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] aria-[pressed=true]:bg-[var(--accent-subtle)] aria-[pressed=true]:text-[var(--accent-fg)] aria-[pressed=true]:border-[var(--accent-muted)] aria-[pressed=true]:font-semibold',
      },
      size: {
        default: 'h-[28px] px-2.5',
        sm: 'h-[26px] px-2 text-[12px]',
        icon: 'h-[28px] w-[28px] p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
