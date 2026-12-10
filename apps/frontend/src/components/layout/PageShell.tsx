import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';

interface PageShellProps {
  className?: string;
  children: ReactNode;
}

/**
 * Page template used by AppLayout (docs/DESIGN.md § 4): every page uses the width of the screen,
 * up to 1920 px, so the freed room shows more content instead of empty bands on the sides.
 */
export function PageShell({ className, children }: PageShellProps) {
  return (
    <div className={cn('mx-auto w-full max-w-[120rem] px-4 py-5 sm:px-6 lg:px-8 lg:py-7', className)}>
      {children}
    </div>
  );
}
