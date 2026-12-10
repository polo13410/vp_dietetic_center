import { CHART_RANGE_PRESETS, type ChartRangePreset, resolveChartRange } from '@vp/types';
import { CalendarRange } from 'lucide-react';
import { useState } from 'react';

import { parisDay } from '../../lib/audit';
import { rangeLabel } from '../../lib/chart-config';
import { cn } from '../../lib/utils';
import { DatePicker } from '../shared/DatePicker';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

const PRESETS = Object.entries(CHART_RANGE_PRESETS) as [ChartRangePreset, string][];

/**
 * A chart's period: a relative preset (kept as such, so a saved chart stays current) or two days.
 * Nothing changes until « Appliquer ».
 */
export function RangePicker({ value, onChange }: { value: string; onChange: (range: string) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const today = parisDay(new Date());
  const days = resolveChartRange(draft, today) ?? resolveChartRange('30d', today)!;
  const valid = !!resolveChartRange(draft, today) && days.from <= days.to;
  const setDay = (side: 'from' | 'to') => (day: string) => setDraft(`${side === 'from' ? day : days.from}..${side === 'to' ? day : days.to}`);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft(value);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" aria-label={`Période : ${rangeLabel(value)}`}>
          <CalendarRange aria-hidden /> {rangeLabel(value)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[27rem] max-w-[calc(100vw-2rem)] space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-muted-foreground">Période</legend>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={draft === key}
                onClick={() => setDraft(key)}
                className={cn(
                  'h-9 rounded-full border px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  draft === key && 'border-primary bg-primary/10 text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="chart-range-from" className="text-sm font-medium text-muted-foreground">
              Du
            </label>
            <DatePicker id="chart-range-from" value={days.from} onChange={(d) => d && setDay('from')(d)} max={days.to} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="chart-range-to" className="text-sm font-medium text-muted-foreground">
              Au
            </label>
            <DatePicker id="chart-range-to" value={days.to} onChange={(d) => d && setDay('to')(d)} min={days.from} />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Annuler
          </Button>
          <Button
            disabled={!valid}
            onClick={() => {
              onChange(draft);
              setOpen(false);
            }}
          >
            Appliquer
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
