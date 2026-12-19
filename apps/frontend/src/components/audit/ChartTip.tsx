import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { cn } from '../../lib/utils';

/** Where a tip points: the top centre of the hovered mark, in px inside the chart's box. */
export interface TipAnchor {
  left: number;
  top: number;
  /** The mark's height, to show the tip under it when there is no room above */
  height: number;
  /** The chart's width, to keep the tip inside it near the edges */
  width: number;
}

/** The anchor of a mark inside its (position: relative) chart box. */
export function anchorOf(mark: Element, box: Element | null): TipAnchor | null {
  if (!box) return null;
  const m = mark.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  return { left: m.left - b.left + m.width / 2, top: m.top - b.top, height: m.height, width: b.width };
}

/**
 * The hover card of a chart: what the mark counts, in words and figures. Never takes the pointer.
 * Above the mark, or under it when the box has no room above (the box may clip, as a scroller).
 */
export function ChartTip({ anchor, children }: { anchor: TipAnchor | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  // Measured before paint: the tip never shows clipped first
  useLayoutEffect(() => {
    if (anchor && ref.current) setBelow(ref.current.offsetHeight + 8 > anchor.top);
  }, [anchor, children]);

  if (!anchor) return null;
  const side = anchor.left < anchor.width * 0.25 ? 'start' : anchor.left > anchor.width * 0.75 ? 'end' : 'center';
  return (
    <div
      ref={ref}
      role="tooltip"
      className={cn(
        'pointer-events-none absolute z-20 min-w-44 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md',
        below ? 'mt-2' : '-mt-2 -translate-y-full',
        side === 'center' && '-translate-x-1/2',
        side === 'end' && '-translate-x-full',
      )}
      style={{ left: anchor.left, top: below ? anchor.top + anchor.height : anchor.top }}
    >
      {children}
    </div>
  );
}

/** A row of a tip: a colour key (optional), a label, a figure on the right. */
export function TipRow({ color, label, value }: { color?: string; label: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      {color && <span className="size-2 shrink-0 rounded-sm" style={{ background: color }} aria-hidden />}
      <span className="flex-1 text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
