import { PATIENT_LAYOUTS as SHARED_LAYOUTS, readLayout as sharedReadLayout } from '@vp/types';
import { describe, expect, it } from 'vitest';

import { isLayoutTab, layoutError, PATIENT_LAYOUTS, readLayout } from './patient-layout';

describe('patient file layouts whitelist', () => {
  it('is the same as the one the frontend uses', () => {
    expect(PATIENT_LAYOUTS).toEqual(SHARED_LAYOUTS);
  });

  it('reads a saved layout the same way as the frontend', () => {
    const saved = {
      blocks: [
        { id: 'timeline', size: 'M', hidden: true },
        { id: 'timeline', size: 'full', hidden: false },
        { id: 'weight', size: 'S', hidden: 'yes' },
        { id: 'nope', size: 'M', hidden: false },
        null,
      ],
    };
    expect(readLayout('mesures', saved)).toEqual(sharedReadLayout('mesures', saved));
    expect(readLayout('mesures', saved)).toEqual([
      { id: 'timeline', size: 'M', hidden: true },
      { id: 'weight', size: 'full', hidden: false },
    ]);
    expect(readLayout('mesures', { blocks: [] })).toBeNull();
    expect(readLayout('mesures', ['weight'])).toBeNull();
  });

  it('reads pinned charts the same way as the frontend, on the tabs that take them only', () => {
    const chart = { title: 'Accès', source: 'audit', metric: 'accesses', x: 'day', range: '30d' };
    const saved = {
      blocks: [
        { id: 'chart:a1', size: 'S', hidden: false, chart },
        { id: 'chart:a1', size: 'M', hidden: false, chart },
        { id: 'chart:b2', size: 'M', hidden: false, chart: { ...chart, metric: 'a b' } },
        { id: 'chart:C3', size: 'M', hidden: false, chart },
        { id: 'activity', size: 'L', hidden: false },
      ],
    };
    expect(readLayout('audit', saved)).toEqual(sharedReadLayout('audit', saved));
    expect(readLayout('audit', saved)).toEqual([
      { id: 'chart:a1', size: 'M', hidden: false, chart },
      { id: 'activity', size: 'L', hidden: false },
    ]);
    expect(readLayout('mesures', { blocks: [{ id: 'chart:a1', size: 'M', hidden: false, chart }] })).toBeNull();
    expect(layoutError('audit', [{ id: 'chart:a1', size: 'S', hidden: false, chart }])).toMatch('largeur');
    expect(layoutError('audit', [{ id: 'chart:a1', size: 'M', hidden: false }])).toMatch('mal formé');
    expect(layoutError('audit', [{ id: 'chart:a1', size: 'M', hidden: false, chart }])).toBeNull();
  });

  it('knows its tabs only', () => {
    expect(isLayoutTab('mesures')).toBe(true);
    expect(isLayoutTab('suivi')).toBe(false);
    expect(isLayoutTab('__proto__')).toBe(false);
    expect(isLayoutTab(1)).toBe(false);
  });

  it('never lets the allergies be hidden, and gives every block a default width it takes', () => {
    for (const blocks of Object.values(PATIENT_LAYOUTS)) {
      for (const block of blocks) {
        expect(block.sizes).toContain(block.size);
        if (block.id.toLowerCase().includes('allergies')) expect(block.hideable).toBe(false);
      }
    }
    expect(layoutError('recapitulatif', [{ id: 'allergies', size: 'full', hidden: false }])).toBeNull();
  });
});
