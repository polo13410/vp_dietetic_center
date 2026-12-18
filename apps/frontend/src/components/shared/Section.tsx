import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';

interface SectionProps {
  title: ReactNode;
  /** Icon shown in a neutral chip next to the title */
  icon?: LucideIcon;
  description?: ReactNode;
  /** Top-right action (a button or link) */
  action?: ReactNode;
  /** Removes the body padding, for a table that runs edge to edge */
  flush?: boolean;
  /** `compact`: smaller header and padding, for dense screens (patient summary, side panel) */
  size?: 'default' | 'compact';
  className?: string;
  /** Anchor of the card, for links that lead to it (« ?onglet=mesures#poids ») */
  id?: string;
  children?: ReactNode;
}

/** The one content card of the app: icon + title + optional action, then content. */
export function Section({
  title,
  icon: Icon,
  description,
  action,
  flush,
  size = 'default',
  className,
  id,
  children,
}: SectionProps) {
  const compact = size === 'compact';

  return (
    <section
      id={id}
      className={cn('scroll-mt-4 rounded-xl border bg-card text-card-foreground shadow-sm', className)}
    >
      <div
        className={cn(
          'flex justify-between gap-3',
          // Compact cards are narrow: the action stays on the title's line. Otherwise it is centred
          // on the title block (icon, title and description), not stuck to its top
          // From tablet width up the description wraps rather than pushing the action under the title
          compact ? 'flex-nowrap items-start px-4 pb-2 pt-3' : 'flex-wrap items-center p-5 sm:flex-nowrap sm:p-6',
        )}
      >
        <div className={cn('flex min-w-0 flex-1 items-center', compact ? 'min-h-11 gap-2.5' : 'gap-3')}>
          {Icon && (
            <span
              className={cn(
                'flex shrink-0 items-center justify-center rounded-lg',
                compact ? 'size-8' : 'size-10',
                'bg-muted text-muted-foreground',
              )}
              aria-hidden
            >
              <Icon className={compact ? 'size-4' : 'size-5'} />
            </span>
          )}
          <div className="min-w-0">
            <h2 className={cn('font-semibold leading-tight', compact ? 'text-lg' : 'text-xl')}>{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children && (
        <div className={cn(!flush && (compact ? 'px-4 pb-4' : 'px-5 pb-5 sm:px-6 sm:pb-6'))}>
          {children}
        </div>
      )}
    </section>
  );
}
