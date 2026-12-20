import { defaultLayout, isDefaultLayout, mergeLayout, PATIENT_LAYOUTS, readLayout } from '@vp/types';
import { describe, expect, it } from 'vitest';

import { blockClasses, fillRows } from './layout-grid';

const ids = (blocks: { id: string }[]) => blocks.map((b) => b.id);

describe('patient file layouts', () => {
  it('gives the default layout when nothing is saved, or nothing usable', () => {
    expect(ids(mergeLayout('mesures', undefined))).toEqual(['weight', 'corpulence', 'height', 'extras', 'timeline']);
    expect(mergeLayout('mesures', { blocks: 'x' })).toEqual(defaultLayout('mesures'));
    expect(mergeLayout('mesures', { blocks: [{ id: 'gone', size: 'M', hidden: false }] })).toEqual(defaultLayout('mesures'));
  });

  it('keeps her order, widths and hidden blocks, dropping a block the app removed since', () => {
    const layout = mergeLayout('mesures', {
      blocks: [
        { id: 'timeline', size: 'M', hidden: false },
        { id: 'weight', size: 'M', hidden: false },
        // The adult BMI block, merged into the weight curve
        { id: 'bmi', size: 'M', hidden: false },
        { id: 'corpulence', size: 'full', hidden: true },
        { id: 'height', size: 'L', hidden: false },
        { id: 'extras', size: 'full', hidden: false },
      ],
    });
    expect(layout.map(({ id, size, hidden }) => ({ id, size, hidden }))).toEqual([
      { id: 'timeline', size: 'M', hidden: false },
      { id: 'weight', size: 'M', hidden: false },
      { id: 'corpulence', size: 'full', hidden: true },
      { id: 'height', size: 'L', hidden: false },
      { id: 'extras', size: 'full', hidden: false },
    ]);
    expect(layout[0].def.title).toBe('Toutes les mesures');
  });

  it('drops unknown and repeated blocks, fixes a width the block does not take, never hides the allergies', () => {
    expect(
      readLayout('recapitulatif', {
        blocks: [
          { id: 'secret', size: 'M', hidden: false },
          { id: 'keyFigures', size: 'S', hidden: 'no' },
          { id: 'keyFigures', size: 'full', hidden: true },
          { id: 'allergies', size: 'M', hidden: true },
          'identity',
        ],
      }),
    ).toEqual([
      { id: 'keyFigures', size: 'L', hidden: false },
      { id: 'allergies', size: 'full', hidden: false },
    ]);
  });

  it('puts a block the app added since after the block it follows by default', () => {
    // Saved before « height » and « extras » existed, in her own order
    const layout = mergeLayout('mesures', {
      blocks: [
        { id: 'timeline', size: 'full', hidden: false },
        { id: 'corpulence', size: 'M', hidden: false },
        { id: 'weight', size: 'full', hidden: false },
      ],
    });
    expect(ids(layout)).toEqual(['timeline', 'corpulence', 'height', 'extras', 'weight']);
    // With none of the blocks before it saved, it goes first
    expect(ids(mergeLayout('mesures', { blocks: [{ id: 'timeline', size: 'full', hidden: false }] }))).toEqual([
      'weight',
      'corpulence',
      'height',
      'extras',
      'timeline',
    ]);
  });

  it('knows the default layout, so a reset saves nothing', () => {
    expect(isDefaultLayout('dossier', defaultLayout('dossier'))).toBe(true);
    const moved = [...defaultLayout('dossier')].reverse();
    expect(isDefaultLayout('dossier', moved)).toBe(false);
    expect(isDefaultLayout('dossier', defaultLayout('dossier').slice(1))).toBe(false);
  });

  it('lists the medical file sections in her order', () => {
    expect(PATIENT_LAYOUTS.dossier.map((b) => b.title).slice(2)).toEqual([
      'Santé, maladies',
      'Antécédents familiaux',
      'Psy',
      'Activité physique et sportive',
      'Histoire du poids et régimes',
      'Allergies',
      'Glycémie',
      'Cholestérol et triglycérides',
      'Aversions',
      'Goûts',
    ]);
  });
});

describe('layout grid', () => {
  it('lets a block left alone on its row take the whole width', () => {
    expect(fillRows([6, 6, 6, 6, 6, 12])).toEqual([6, 6, 6, 6, 12, 12]);
    expect(fillRows([12, 6, 12])).toEqual([12, 12, 12]);
    expect(fillRows([4, 8, 4, 4, 4])).toEqual([4, 8, 4, 4, 4]);
    expect(fillRows([6])).toEqual([12]);
    expect(fillRows([4, 4, 12])).toEqual([4, 4, 12]);
  });

  it('gives the summary its former layout: a third and two thirds, pairs on a tablet', () => {
    const sizes = defaultLayout('recapitulatif').map((b) => b.size);
    expect(blockClasses(sizes, 'md')).toEqual([
      'col-span-12 md:col-span-12 lg:col-span-12', // allergies
      'col-span-12 md:col-span-6 lg:col-span-4', // identity
      'col-span-12 md:col-span-6 lg:col-span-8', // key figures
      'col-span-12 md:col-span-6 lg:col-span-4', // last session
      'col-span-12 md:col-span-6 lg:col-span-4', // aversions
      'col-span-12 md:col-span-12 lg:col-span-4', // to do, alone on its row on a tablet
      'col-span-12 md:col-span-12 lg:col-span-12', // GP reports
    ]);
  });

  it('keeps every block whole width until lg on the measures tab', () => {
    expect(blockClasses(['full', 'M', 'M', 'full'], 'lg')).toEqual([
      'col-span-12 lg:col-span-12',
      'col-span-12 lg:col-span-6',
      'col-span-12 lg:col-span-6',
      'col-span-12 lg:col-span-12',
    ]);
    // A single growth chart takes the whole width
    expect(blockClasses(['full', 'M', 'full'], 'lg')[1]).toBe('col-span-12 lg:col-span-12');
  });
});
