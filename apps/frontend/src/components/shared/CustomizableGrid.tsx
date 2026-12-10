import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  type ScreenReaderInstructions,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ChartTile, LayoutBlock, LayoutBlockId, LayoutSize, LayoutTab, ResolvedLayoutBlock } from '@vp/types';
import { Check, Eye, EyeOff, GripVertical, LayoutGrid, RotateCcw } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { useLayout } from '../../hooks/useLayout';
import { blockClasses, type GridProfile, SIZE_LABELS } from '../../lib/layout-grid';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';

/** What a block shows. `available: false`: nothing to show for this patient (no data), as before. */
export interface GridBlock {
  render: () => ReactNode;
  available?: boolean;
}

interface CustomizableGridProps<T extends LayoutTab> {
  tab: T;
  profile: GridProfile;
  /** The content of each block; a block left out is not part of this screen */
  blocks: { [K in LayoutBlockId<T>]?: GridBlock };
  /** How a chart she pinned shows (tabs that take charts); it can change or remove itself */
  tile?: (chart: ChartTile, edit: { change: (chart: ChartTile) => void; remove: () => void }) => ReactNode;
  /** Offers « Personnaliser »; otherwise her layout is only applied */
  customizable?: boolean;
  /** Where her layout applies, said while arranging (default: every patient's file) */
  scope?: string;
  className?: string;
}

const instructions: ScreenReaderInstructions = {
  draggable:
    'Pour déplacer ce bloc, appuyez sur Espace ou Entrée, puis utilisez les flèches. Appuyez de nouveau sur Espace ou Entrée pour le déposer, ou sur Échap pour annuler.',
};

/**
 * The blocks of a tab of the patient's file in her layout: her order, her widths, without the ones
 * she hid (the same for every patient). « Personnaliser » lets her drag the blocks (mouse, finger
 * or keyboard), choose their width, hide them and show them again, or go back to the default
 * layout; each change is saved on her account. On a phone every block takes the whole width.
 */
export function CustomizableGrid<T extends LayoutTab>({
  tab,
  profile,
  blocks: content,
  tile,
  customizable = true,
  scope = 'Cette disposition vaut pour tous vos patients.',
  className,
}: CustomizableGridProps<T>) {
  const layout = useLayout(tab);
  const [editing, setEditing] = useState(false);
  const contentOf = (b: LayoutBlock): GridBlock | undefined => {
    const { chart } = b;
    if (!chart) return (content as Record<string, GridBlock | undefined>)[b.id];
    if (!tile) return undefined;
    const others = () => layout.blocks.filter((o) => o.id !== b.id);
    return {
      render: () =>
        tile(chart, {
          change: (next) => layout.setBlocks(layout.blocks.map((o) => (o.id === b.id ? { ...o, chart: next } : o))),
          remove: () => layout.setBlocks(others()),
        }),
    };
  };
  const editButton = useRef<HTMLButtonElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Keyboard focus follows the switch between reading and arranging
  useEffect(() => {
    if (editing) doneButton.current?.focus();
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (editing) {
    return (
      <EditGrid
        layout={layout}
        profile={profile}
        contentOf={contentOf}
        className={className}
        scope={scope}
        doneButton={doneButton}
        onDone={() => {
          layout.flush();
          setEditing(false);
        }}
      />
    );
  }

  const shown = layout.blocks.filter((b) => {
    const block = contentOf(b);
    return !b.hidden && block && block.available !== false;
  });
  const classes = blockClasses(
    shown.map((b) => b.size),
    profile,
  );

  return (
    <div className={cn('space-y-3', className)}>
      {customizable && (
        <div className="flex justify-end">
          <Button ref={editButton} size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <LayoutGrid aria-hidden /> Personnaliser
          </Button>
        </div>
      )}
      <div className="grid grid-cols-12 gap-4">
        {shown.map((b, i) => (
          // A block with nothing to show today takes no room; a card fills its row's height
          <div key={b.id} className={cn(classes[i], 'min-w-0 empty:hidden [&>section]:h-full')} data-layout-block={b.id}>
            {contentOf(b)!.render()}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Arranging ────────────────────────────────────────────────────────────────

function EditGrid({
  layout,
  profile,
  contentOf,
  className,
  scope,
  doneButton,
  onDone,
}: {
  layout: ReturnType<typeof useLayout>;
  profile: GridProfile;
  contentOf: (b: LayoutBlock) => GridBlock | undefined;
  className?: string;
  scope: string;
  doneButton: React.RefObject<HTMLButtonElement | null>;
  onDone: () => void;
}) {
  const all = layout.blocks;
  const hiddenTitle = useId();
  const onScreen = all.filter((b) => contentOf(b));
  const visible = onScreen.filter((b) => !b.hidden);
  const hidden = onScreen.filter((b) => b.hidden);
  const classes = blockClasses(
    visible.map((b) => b.size),
    profile,
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const change = (id: string, patch: Partial<Pick<ResolvedLayoutBlock, 'size' | 'hidden'>>) =>
    layout.setBlocks(all.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = all.findIndex((b) => b.id === active.id);
    const to = all.findIndex((b) => b.id === over.id);
    if (from >= 0 && to >= 0) layout.setBlocks(arrayMove(all, from, to));
  };

  const titleOf = (id: UniqueIdentifier) => all.find((b) => b.id === id)?.def.title ?? '';
  const positionOf = (id: UniqueIdentifier) => visible.findIndex((b) => b.id === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      `« ${titleOf(active.id)} » saisi, position ${positionOf(active.id)} sur ${visible.length}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `« ${titleOf(active.id)} » en position ${positionOf(over.id)} sur ${visible.length}.`
        : `« ${titleOf(active.id)} » n’est plus au-dessus d’une position.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `« ${titleOf(active.id)} » déposé en position ${positionOf(over.id)} sur ${visible.length}.`
        : `« ${titleOf(active.id)} » déposé.`,
    onDragCancel: ({ active }) =>
      `Déplacement annulé. « ${titleOf(active.id)} » reste en position ${positionOf(active.id)}.`,
  };

  return (
    <div className={cn('space-y-3', className)} role="region" aria-label="Personnaliser l’onglet">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-primary/50 bg-accent/40 px-4 py-3">
        <p className="min-w-0 flex-1 text-base">
          Déplacez les blocs avec la poignée, choisissez leur largeur ou masquez-les. {scope}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={layout.reset}>
            <RotateCcw aria-hidden /> Réinitialiser
          </Button>
          <Button ref={doneButton} onClick={onDone}>
            <Check aria-hidden /> Terminer
          </Button>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{ announcements, screenReaderInstructions: instructions }}
      >
        <SortableContext items={visible.map((b) => b.id)} strategy={rectSortingStrategy}>
          <ol className="grid grid-cols-12 gap-4" aria-label="Blocs affichés, dans l’ordre">
            {visible.map((b, i) => (
              <SortableBlock
                key={b.id}
                block={b}
                className={classes[i]}
                content={contentOf(b)!}
                onSize={(size) => change(b.id, { size })}
                onHide={() => change(b.id, { hidden: true })}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>

      {hidden.length > 0 && (
        <section className="rounded-xl border border-dashed p-4" aria-labelledby={hiddenTitle}>
          <h3 id={hiddenTitle} className="text-lg font-medium">
            Blocs masqués
          </h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {hidden.map((b) => (
              <li key={b.id}>
                <Button variant="outline" onClick={() => change(b.id, { hidden: false })}>
                  <Eye aria-hidden /> Afficher « {b.def.title} »
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function SortableBlock({
  block,
  className,
  content,
  onSize,
  onHide,
}: {
  block: ResolvedLayoutBlock;
  className: string;
  content: GridBlock;
  onSize: (size: LayoutSize) => void;
  onHide: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
  });
  const { title, sizes, hideable } = block.def;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        className,
        'min-w-0 rounded-xl border-2 border-dashed border-primary/40 bg-card p-2',
        isDragging && 'relative z-10 shadow-lg',
      )}
      data-layout-block={block.id}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={setActivatorNodeRef}
          variant="ghost"
          size="icon"
          className="cursor-grab touch-none active:cursor-grabbing"
          aria-label={`Déplacer « ${title} »`}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden />
        </Button>
        <p className="min-w-0 flex-1 truncate text-base font-medium">{title}</p>
        {sizes.length > 1 && (
          <select
            aria-label={`Largeur de « ${title} »`}
            value={block.size}
            onChange={(e) => onSize(e.target.value as LayoutSize)}
            className="min-h-11 max-w-full rounded-lg border border-input bg-card px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {sizes.map((size) => (
              <option key={size} value={size}>
                {SIZE_LABELS[size]}
              </option>
            ))}
          </select>
        )}
        {hideable ? (
          <Button variant="ghost" size="icon" aria-label={`Masquer « ${title} »`} onClick={onHide}>
            <EyeOff aria-hidden />
          </Button>
        ) : (
          <span className="px-2 text-sm text-muted-foreground">Toujours affiché</span>
        )}
      </div>
      {/* A preview only: nothing in it can be used while arranging */}
      <div inert aria-hidden className="pointer-events-none mt-2 max-h-64 select-none overflow-hidden opacity-80">
        {content.available === false ? (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
            Rien à afficher pour l’instant : le bloc apparaîtra quand il y aura des données.
          </p>
        ) : (
          content.render()
        )}
      </div>
    </li>
  );
}
