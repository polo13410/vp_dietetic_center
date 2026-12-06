import { Filter } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

import { type ColumnFilterDef, type FilterValue, isActiveFilter, matchesFilter } from '../../../lib/table';
import { cn } from '../../../lib/utils';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { DatePicker } from '../DatePicker';

/**
 * The filter of one column, in a small window opened by the funnel beside its header: « contient »
 * for a text, boxes to tick for a list of values, a range for a date or a number. The funnel is
 * filled while the filter is on, and says so to screen readers. Changes apply as she types.
 */
export function ColumnFilter({
  label,
  def,
  value,
  onChange,
}: {
  /** The column's name, as in its header */
  label: string;
  def: ColumnFilterDef;
  value: FilterValue | undefined;
  onChange: (value: FilterValue | undefined) => void;
}) {
  const active = isActiveFilter(value);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Filtrer la colonne ${label}${active ? ' (filtre actif)' : ''}`}
          className={cn('relative shrink-0 text-muted-foreground', active && 'bg-accent text-primary')}
        >
          <Filter className={cn('!size-4', active && 'fill-current')} aria-hidden />
          {active && <span className="absolute right-2 top-2 size-2 rounded-full bg-primary" aria-hidden />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3 text-base font-normal text-foreground">
        <p className="text-sm font-medium text-muted-foreground">Filtrer : {label}</p>
        <FilterInput label={label} def={def} value={value} onChange={onChange} />
        {active && (
          <Button variant="outline" size="sm" className="w-full" onClick={() => onChange(undefined)}>
            Effacer ce filtre
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function FilterInput({
  label,
  def,
  value,
  onChange,
}: {
  label: string;
  def: ColumnFilterDef;
  value: FilterValue | undefined;
  onChange: (value: FilterValue | undefined) => void;
}) {
  const id = useId();
  switch (def.type) {
    case 'text':
      return (
        <>
          <label htmlFor={id} className="sr-only">
            {label} contient
          </label>
          <Input
            id={id}
            type="search"
            autoFocus
            placeholder={def.placeholder ?? 'Contient…'}
            value={value?.type === 'text' ? value.value : ''}
            onChange={(e) => onChange({ type: 'text', value: e.target.value })}
          />
        </>
      );
    case 'enum':
      return <ValueList id={id} label={label} def={def} value={value} onChange={onChange} />;
    case 'date': {
      const range = value?.type === 'date' ? value : { type: 'date' as const };
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-from`} className="text-sm font-medium text-muted-foreground">
              Du
            </label>
            <DatePicker id={`${id}-from`} value={range.from ?? ''} onChange={(day) => onChange({ ...range, from: day || undefined })} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-to`} className="text-sm font-medium text-muted-foreground">
              Au
            </label>
            <DatePicker id={`${id}-to`} value={range.to ?? ''} onChange={(day) => onChange({ ...range, to: day || undefined })} />
          </div>
        </div>
      );
    }
    case 'number':
      return <NumberRange id={id} def={def} value={value} onChange={onChange} />;
  }
}

/** Beyond this many choices, a field narrows the list as she types. */
const SEARCH_FROM = 8;

/** Boxes to tick, one per value; a long list (formulas, payers, addresses) gets a field to find one. */
function ValueList({
  id,
  label,
  def,
  value,
  onChange,
}: {
  id: string;
  label: string;
  def: Extract<ColumnFilterDef, { type: 'enum' }>;
  value: FilterValue | undefined;
  onChange: (value: FilterValue | undefined) => void;
}) {
  const [search, setSearch] = useState('');
  const ticked = value?.type === 'enum' ? value.values : [];
  const toggle = (option: string, on: boolean) =>
    onChange({ type: 'enum', values: on ? [...ticked, option] : ticked.filter((v) => v !== option) });
  const withSearch = def.options.length > SEARCH_FROM;
  const shown = withSearch ? def.options.filter((o) => matchesFilter(o.label, { type: 'text', value: search })) : def.options;
  return (
    <>
      {withSearch && (
        <>
          <label htmlFor={id} className="sr-only">
            Chercher parmi les valeurs de {label}
          </label>
          <Input id={id} type="search" autoFocus placeholder="Chercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </>
      )}
      <fieldset className="max-h-72 overflow-y-auto">
        <legend className="sr-only">{label}</legend>
        {shown.map((option) => (
          <label key={option.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 hover:bg-accent">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-primary"
              checked={ticked.includes(option.value)}
              onChange={(e) => toggle(option.value, e.target.checked)}
            />
            <span className="min-w-0 break-words">{option.label}</span>
          </label>
        ))}
        {shown.length === 0 && (
          <p className="px-1 py-2 text-sm text-muted-foreground">{def.options.length ? 'Aucune valeur ne correspond.' : 'Aucune valeur.'}</p>
        )}
      </fieldset>
    </>
  );
}

/** « 1,5 » or « 1.5 »; empty: no bound; anything else: not a number. */
export function parseNumber(text: string): number | undefined | null {
  const clean = text.trim().replace(/\s/g, '').replace(',', '.');
  if (clean === '') return undefined;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function NumberRange({
  id,
  def,
  value,
  onChange,
}: {
  id: string;
  def: Extract<ColumnFilterDef, { type: 'number' }>;
  value: FilterValue | undefined;
  onChange: (value: FilterValue | undefined) => void;
}) {
  const range = value?.type === 'number' ? value : { type: 'number' as const };
  // The text as typed (« 1, » on the way to « 1,5 »)
  const [text, setText] = useState({ min: range.min?.toString() ?? '', max: range.max?.toString() ?? '' });
  // Cleared from outside (« Effacer ce filtre »): empty fields
  const cleared = value === undefined;
  useEffect(() => {
    if (cleared) setText({ min: '', max: '' });
  }, [cleared]);
  const change = (bound: 'min' | 'max', typed: string) => {
    setText((prev) => ({ ...prev, [bound]: typed }));
    const n = parseNumber(typed);
    if (n === null) return;
    onChange({ ...range, [bound]: n === undefined ? undefined : def.integer ? Math.round(n) : n });
  };
  const unit = def.unit ? ` (${def.unit})` : '';
  return (
    <div className="grid grid-cols-2 gap-3">
      {(['min', 'max'] as const).map((bound) => (
        <div key={bound} className="space-y-1.5">
          <label htmlFor={`${id}-${bound}`} className="text-sm font-medium text-muted-foreground">
            {bound === 'min' ? 'De' : 'À'}
            {unit}
          </label>
          <Input
            id={`${id}-${bound}`}
            inputMode={def.integer ? 'numeric' : 'decimal'}
            value={text[bound]}
            onChange={(e) => change(bound, e.target.value)}
          />
        </div>
      ))}
    </div>
  );
}
