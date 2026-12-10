import { Filter } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';

import {
  type ColumnFilterDef,
  containsOf,
  type FilterValue,
  isActiveFilter,
  listFilterValue,
  optionsContaining,
} from '../../../lib/table';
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
  children,
}: {
  /** The column's name, as in its header */
  label: string;
  def: ColumnFilterDef;
  value: FilterValue | undefined;
  onChange: (value: FilterValue | undefined) => void;
  /** A visible button's text, outside a table (a filter bar), instead of the funnel */
  children?: ReactNode;
}) {
  const active = isActiveFilter(value);
  return (
    <Popover>
      <PopoverTrigger asChild>
        {children ? (
          <Button variant="outline" size="sm" className={cn(active && 'border-primary text-primary')}>
            <Filter className={cn('!size-4', active && 'fill-current')} aria-hidden />
            {children}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Filtrer la colonne ${label}${active ? ' (filtre actif)' : ''}`}
            className={cn('relative shrink-0 text-muted-foreground', active && 'bg-accent text-primary')}
          >
            <Filter className={cn('!size-4', active && 'fill-current')} aria-hidden />
            {active && <span className="absolute right-2 top-2 size-2 rounded-full bg-primary" aria-hidden />}
          </Button>
        )}
      </PopoverTrigger>
      {/* Fits its content between 18 and 28rem, never wider or taller than the room left on screen */}
      <PopoverContent
        align="start"
        collisionPadding={8}
        className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-max min-w-72 max-w-[min(28rem,var(--radix-popover-content-available-width))] flex-col gap-3 text-base font-normal text-foreground"
      >
        <p className="truncate text-sm font-medium text-muted-foreground">Filtrer : {label}</p>
        <FilterInput label={label} def={def} value={value} onChange={onChange} />
        {active && (
          <Button variant="outline" size="sm" className="w-full shrink-0" onClick={() => onChange(undefined)}>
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

/**
 * Boxes to tick, one per value. A long list (formulas, payers, addresses) gets a field on top:
 * it narrows the boxes shown and, while nothing is ticked, filters by itself (« contient »:
 * « 2a01:cb15 » keeps every address starting so). Ticked values win over the text.
 */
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
  const contains = containsOf(value);
  const [search, setSearch] = useState(contains ?? '');
  // Cleared from outside (« Effacer ce filtre »): empty field
  const cleared = value === undefined;
  useEffect(() => {
    if (cleared) setSearch('');
  }, [cleared]);
  const ticked = value?.type === 'enum' && !contains ? value.values : [];
  const toggle = (option: string, on: boolean) =>
    onChange(listFilterValue(def.options, on ? [...ticked, option] : ticked.filter((v) => v !== option), search));
  const type = (text: string) => {
    setSearch(text);
    // With boxes ticked, the text only narrows the list
    if (ticked.length) return;
    const clean = text.trim();
    // A typed value matches nothing until it is whole (« 90.12. » is no address yet)
    if (def.typed) onChange(clean ? { type: 'enum', values: def.typed.valid(clean) ? [clean] : [], text } : undefined);
    else onChange(listFilterValue(def.options, [], text));
  };
  const withSearch = !!def.typed || def.options.length > SEARCH_FROM;
  const shown = withSearch ? optionsContaining(def.options, search) : def.options;
  return (
    <>
      {withSearch && (
        <div className="shrink-0 space-y-1.5">
          <label htmlFor={id} className="sr-only">
            Chercher parmi les valeurs de {label}, ou filtrer sur ce texte
          </label>
          <Input
            id={id}
            type="search"
            autoFocus
            placeholder="Contient…"
            value={search}
            onChange={(e) => type(e.target.value)}
            className={cn(def.mono && 'font-mono')}
          />
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {contains && def.typed
              ? def.typed.valid(contains)
                ? `Filtré sur ${contains}`
                : def.typed.hint
              : contains
              ? `Toutes les valeurs contenant ce texte (${shown.length})`
              : ticked.length
                ? `${ticked.length} valeur${ticked.length > 1 ? 's' : ''} cochée${ticked.length > 1 ? 's' : ''}`
                : (def.typed?.hint ?? 'Tapez un texte ou cochez des valeurs')}
          </p>
        </div>
      )}
      {/* The list scrolls on its own; the field and the button above and below stay in view */}
      {/* min-w-0: a fieldset is as wide as its longest value by default, ellipses never show */}
      <fieldset className="-mx-2 min-h-0 min-w-0 overflow-y-auto overscroll-contain border-y px-2 py-1">
        <legend className="sr-only">{label}</legend>
        {shown.map((option) => (
          <label
            key={option.value}
            title={option.label}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-accent has-[:focus-visible]:bg-accent"
          >
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-primary"
              checked={ticked.includes(option.value)}
              onChange={(e) => toggle(option.value, e.target.checked)}
            />
            <span className={cn('min-w-0 truncate', def.mono && 'font-mono text-sm')}>{option.label}</span>
          </label>
        ))}
        {shown.length === 0 && (
          <p className="px-2 py-2 text-sm text-muted-foreground">{def.options.length ? 'Aucune valeur ne correspond.' : 'Aucune valeur.'}</p>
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
