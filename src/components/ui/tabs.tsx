import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '@/lib/utils';

const Tabs = TabsPrimitive.Root;

/**
 * Styled after GitHub Primer UnderlineNav: hairline bottom border, subtle pill hover,
 * and Primer coral-orange 2px bottom indicator on active tab.
 */
const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn('inline-flex items-center gap-1', className)}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'relative inline-flex h-[40px] items-center gap-1.5 px-2.5 text-[13px] font-medium whitespace-nowrap text-[var(--fg-muted)] transition-colors duration-150 cursor-pointer select-none hover:text-[var(--fg-default)] before:pointer-events-none before:absolute before:inset-x-0.5 before:inset-y-1.5 before:rounded-[6px] before:bg-transparent before:transition-colors hover:before:bg-[var(--border-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-[-2px] data-[state=active]:font-semibold data-[state=active]:text-[var(--fg-default)] after:pointer-events-none after:absolute after:inset-x-1.5 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent after:transition-colors data-[state=active]:after:bg-[var(--underline-active)] [&>*]:relative',
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn('flex-1 min-h-0 outline-none', className)}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
