import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChartTile } from '@vp/types';
import { Plus } from 'lucide-react';
import { useState } from 'react';

import { useLayout } from '../../hooks/useLayout';
import api from '../../lib/api';
import { newTileId } from '../../lib/chart-config';
import { CustomizableGrid } from '../shared/CustomizableGrid';
import { Button } from '../ui/button';

import { sourceInfoQuery } from './ChartParts';
import { ChartTileCard, TileDialog } from './ChartTileCard';

const NO_FILTER = {};

/**
 * Her own charts on the home dashboard, over the data she may see (her appointments, her patients'
 * measurements, her invoices: the API scopes each source). Nothing shows for a user without any.
 */
export function PracticeCharts() {
  const queryClient = useQueryClient();
  const { data: sources } = useQuery({
    queryKey: ['charts', 'sources'],
    queryFn: async () => (await api.get<{ key: string; label: string }[]>('/charts/sources')).data,
    staleTime: Infinity,
  });
  const layout = useLayout('charts');
  const [draft, setDraft] = useState<ChartTile | null>(null);

  if (!Array.isArray(sources) || sources.length === 0) return null;

  // A new chart starts on the first source's first measure, per day over 30 days
  const add = async () => {
    const info = await queryClient.fetchQuery(sourceInfoQuery(sources[0].key));
    setDraft({ title: '', source: sources[0].key, metric: info.metrics[0]?.key ?? '', x: 'day', range: '30d' });
  };

  return (
    <section aria-labelledby="my-charts" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="my-charts" className="text-xl font-semibold">
          Mes graphiques
        </h2>
        <Button variant="outline" onClick={() => void add()}>
          <Plus aria-hidden /> Ajouter un graphique
        </Button>
      </div>
      {layout.blocks.length === 0 && (
        <p className="rounded-xl border border-dashed p-5 text-base text-muted-foreground">
          Suivez votre activité dans le temps : ajoutez un graphique, il restera ici.
        </p>
      )}
      {/* Always mounted: mounting it on the first chart would reload her profile and hide that chart until saved */}
      <CustomizableGrid
        tab="charts"
        profile="lg"
        blocks={{}}
        customizable={layout.blocks.length > 0}
        scope="Cette disposition est enregistrée sur votre compte."
        tile={(chart, edit) => <ChartTileCard tile={chart} filter={NO_FILTER} onChange={edit.change} onRemove={edit.remove} />}
      />
      {draft && (
        <TileDialog
          tile={draft}
          sources={sources}
          filter={NO_FILTER}
          onClose={() => setDraft(null)}
          onSave={(chart) => {
            layout.setBlocks([...layout.blocks, { id: newTileId(), size: 'M', hidden: false, chart }]);
            setDraft(null);
          }}
        />
      )}
    </section>
  );
}
