import { useQueryClient } from '@tanstack/react-query';
import type { ChartTile } from '@vp/types';
import { BarChart3, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { type ChartConfig, chartTitle, configToTile, rangeLabel, tileToConfig } from '../../lib/chart-config';
import { Field } from '../shared/Field';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

import { ChartBody, ChartMenus, type PickFor, sourceInfoQuery, useChart } from './ChartParts';
import { RangePicker } from './RangePicker';

const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/**
 * A chart on a dashboard, over the page's filter: a pinned one (« Modifier » reopens it in the
 * editor) or one of the app's. A chart its source can no longer draw says why, nothing more.
 */
export function ChartTileCard({
  tile,
  filter,
  pickFor,
  onChange,
  onRemove,
  hideNone,
}: {
  tile: ChartTile;
  hideNone?: boolean;
  filter: Record<string, string | string[]>;
  pickFor?: PickFor;
  /** A pinned chart: can be changed and removed */
  onChange?: (tile: ChartTile) => void;
  onRemove?: () => void;
}) {
  const config = tileToConfig(tile);
  const chart = useChart(config, filter);
  const [editing, setEditing] = useState(false);
  const total = chart.result.data && !chart.error ? `${fmt(chart.result.data.total)} ${chart.metric.toLowerCase()}` : null;

  return (
    <Section
      icon={BarChart3}
      title={tile.title}
      description={onChange ? [rangeLabel(tile.range), total].filter(Boolean).join(' · ') : !hideNone && total}
      action={
        onChange && (
          <Button variant="ghost" size="icon" aria-label={`Modifier « ${tile.title} »`} onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
          </Button>
        )
      }
    >
      <ChartBody chart={chart} config={config} pickFor={pickFor} hideNone={hideNone} />
      {onChange && editing && (
        <TileDialog
          tile={tile}
          filter={filter}
          onClose={() => setEditing(false)}
          onSave={(next) => {
            onChange(next);
            setEditing(false);
          }}
          onRemove={onRemove}
        />
      )}
    </Section>
  );
}

/**
 * The chart editor in a dialog: its title, period, measure and axes, drawn as they change.
 * `sources`: the datasets she may choose from (one: no choice). Removes the tile when it can.
 */
export function TileDialog({
  tile,
  sources,
  filter,
  onClose,
  onSave,
  onRemove,
}: {
  tile: ChartTile;
  sources?: { key: string; label: string }[];
  filter: Record<string, string | string[]>;
  onClose: () => void;
  onSave: (tile: ChartTile) => void;
  onRemove?: () => void;
}) {
  const [config, setConfig] = useState<ChartConfig>(() => tileToConfig(tile));
  const [title, setTitle] = useState(tile.title);
  const chart = useChart(config, filter);
  const auto = chart.info ? chartTitle(config, chart.info) : '';
  const queryClient = useQueryClient();
  // Each source has its own measures: start again from its first one
  const switchSource = async (source: string) => {
    const info = await queryClient.fetchQuery(sourceInfoQuery(source));
    setConfig({ source, metric: info.metrics[0]?.key ?? '', x: { time: 'day' }, range: config.range });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(configToTile(config, title.trim() || auto));
          }}
        >
          <DialogHeader>
            <DialogTitle>{onRemove ? 'Modifier le graphique' : 'Nouveau graphique'}</DialogTitle>
            <DialogDescription>La période reste relative : « 30 derniers jours » suit les jours qui passent.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Titre" className="min-w-60 flex-1">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={auto} maxLength={80} />
            </Field>
            <RangePicker value={config.range} onChange={(range) => setConfig({ ...config, range })} />
          </div>
          {sources && sources.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Données">
              {sources.map((s) => (
                <Button
                  key={s.key}
                  type="button"
                  variant={s.key === config.source ? 'default' : 'outline'}
                  aria-pressed={s.key === config.source}
                  onClick={() => s.key !== config.source && void switchSource(s.key)}
                >
                  {s.label}
                </Button>
              ))}
            </div>
          )}
          {chart.info && (
<ChartMenus config={config} info={chart.info} onChange={setConfig} />
          )}
          <ChartBody chart={chart} config={config} />
          <DialogFooter className="gap-2">
            {onRemove && (
              <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={onRemove}>
                <Trash2 aria-hidden /> Retirer du tableau de bord
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!chart.info || !!chart.error}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
