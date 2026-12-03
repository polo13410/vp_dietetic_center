import { SearchX } from 'lucide-react';

import type { Area } from '../../layout/areas';
import { Button } from '../../ui/button';
import { EmptyState } from '../EmptyState';

/**
 * The only row of a table whose filters keep every row out. The headers stay in place, so a
 * filter being typed is not lost.
 */
export function FilteredEmptyRow({ colSpan, onReset, area }: { colSpan: number; onReset: () => void; area?: Area }) {
  return (
    <tr>
      <td colSpan={colSpan}>
        <EmptyState
          icon={SearchX}
          area={area}
          title="Aucune ligne ne correspond à ces filtres."
          action={
            <Button variant="outline" onClick={onReset}>
              Réinitialiser les filtres
            </Button>
          }
        />
      </td>
    </tr>
  );
}
