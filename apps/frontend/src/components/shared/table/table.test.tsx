import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { type ColumnFilterDef, type FilterValue, listFilter } from '../../../lib/table';

import { ColumnFilter, parseNumber } from './ColumnFilter';
import { SortableHeader } from './SortableHeader';
import { TableFiltersBar } from './TableFiltersBar';

function Header({ sort, onSort }: { sort: { key: 'name' | 'age'; dir: 'asc' | 'desc' }; onSort: (key: 'name' | 'age') => void }) {
  return (
    <table>
      <thead>
        <tr>
          <SortableHeader label="Nom" sortKey="name" sort={sort} onSort={onSort} />
          <SortableHeader label="Âge" sortKey="age" sort={sort} onSort={onSort} />
        </tr>
      </thead>
    </table>
  );
}

describe('SortableHeader', () => {
  it('tells how the table is sorted and sorts on click', () => {
    const onSort = vi.fn();
    render(<Header sort={{ key: 'age', dir: 'desc' }} onSort={onSort} />);
    const [name, age] = screen.getAllByRole('columnheader');
    expect(age).toHaveAttribute('aria-sort', 'descending');
    expect(name).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(screen.getByRole('button', { name: 'Nom' }));
    expect(onSort).toHaveBeenCalledWith('name');
  });
});

function Filter({ def, initial }: { def: ColumnFilterDef; initial?: FilterValue }) {
  const [value, setValue] = useState<FilterValue | undefined>(initial);
  return (
    <>
      <ColumnFilter label="Statut" def={def} value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value ?? null)}</output>
    </>
  );
}

const value = () => JSON.parse(screen.getByTestId('value').textContent!);

describe('ColumnFilter', () => {
  it('ticks values of a list, shows the filter is on, and clears it', () => {
    render(
      <Filter
        def={{ type: 'enum', options: [{ value: 'CASH', label: 'Espèces' }, { value: 'CARD', label: 'Carte' }] }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Carte' }));
    expect(value()).toEqual({ type: 'enum', values: ['CARD'] });
    expect(screen.getByRole('button', { name: 'Filtrer la colonne Statut (filtre actif)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer ce filtre' }));
    expect(value()).toBeNull();
  });

  it('narrows a long list of values as she types, and ticks one', () => {
    render(<Filter def={listFilter(['Suivi 45 min', 'Bilan', 'Suivi 30 min', 'Bilan', null, 'A', 'B', 'C', 'D', 'E', 'F'])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    // Each value once
    expect(screen.getAllByRole('checkbox')).toHaveLength(9);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'suivi 45' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suivi 45 min' }));
    expect(value()).toEqual({ type: 'enum', values: ['Suivi 45 min'] });
  });

  it('filters on the typed text while nothing is ticked, the ticked values once some are', () => {
    render(<Filter def={listFilter(['Suivi 45 min', 'Suivi 30 min', 'Bilan', 'A', 'B', 'C', 'D', 'E', 'F'])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: 'suivi' } });
    expect(value()).toEqual({ type: 'enum', values: ['Suivi 30 min', 'Suivi 45 min'], text: 'suivi' });
    expect(screen.getByText('Toutes les valeurs contenant ce texte (2)')).toBeInTheDocument();
    // A tick wins over the text…
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suivi 45 min' }));
    expect(value()).toEqual({ type: 'enum', values: ['Suivi 45 min'] });
    // …which then only narrows the list
    fireEvent.change(field, { target: { value: 'suivi 30' } });
    expect(value()).toEqual({ type: 'enum', values: ['Suivi 45 min'] });
    // Unticked: the text filters again
    fireEvent.change(field, { target: { value: 'suivi' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suivi 45 min' }));
    expect(value()).toEqual({ type: 'enum', values: ['Suivi 30 min', 'Suivi 45 min'], text: 'suivi' });
    // Cleared: the field empties
    fireEvent.click(screen.getByRole('button', { name: 'Effacer ce filtre' }));
    expect(value()).toBeNull();
    expect(field).toHaveValue('');
  });

  it('filters a text as she types', () => {
    render(<Filter def={{ type: 'text' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    fireEvent.change(screen.getByLabelText('Statut contient'), { target: { value: 'dup' } });
    expect(value()).toEqual({ type: 'text', value: 'dup' });
  });

  it('takes a number range with a decimal comma', () => {
    render(<Filter def={{ type: 'number', unit: '€' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    fireEvent.change(screen.getByLabelText('De (€)'), { target: { value: '12,5' } });
    fireEvent.change(screen.getByLabelText('À (€)'), { target: { value: '40' } });
    expect(value()).toEqual({ type: 'number', min: 12.5, max: 40 });
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber(' ')).toBeUndefined();
  });

  it('takes a date range', () => {
    render(<Filter def={{ type: 'date' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    const from = screen.getByLabelText('Du');
    fireEvent.change(from, { target: { value: '01/03/2026' } });
    fireEvent.blur(from);
    expect(value()).toEqual({ type: 'date', from: '2026-03-01' });
  });
});

describe('TableFiltersBar', () => {
  it('shows nothing without a filter, else the count and the reset button', () => {
    const onReset = vi.fn();
    const { rerender, container } = render(<TableFiltersBar activeCount={0} onReset={onReset} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<TableFiltersBar activeCount={2} shown={3} onReset={onReset} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 filtres actifs · 3 lignes');
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }));
    expect(onReset).toHaveBeenCalled();
  });
});
