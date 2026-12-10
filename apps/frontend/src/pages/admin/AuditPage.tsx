import { useSearchParams } from 'react-router';

import { AuditJournal } from '../../components/audit/AuditJournal';
import { AuditSurveillance } from '../../components/audit/AuditSurveillance';
import { PageHeader } from '../../components/shared/PageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useTableFilters } from '../../hooks/useTableFilters';
import type { Column } from '../../lib/audit';
import type { Filters } from '../../lib/table';

/**
 * Security monitoring and the journal of who read or changed what. Patients appear as
 * references only: the admin manages the app, not patients. The tab is in the URL
 * (`?tab=journal`); the filters stay here so the surveillance tab can open the journal on them.
 */
export default function AuditPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'journal' ? 'journal' : 'surveillance';
  const table = useTableFilters<Column>();
  const { setFilter, reset } = table;

  /** The journal, filtered as given (the current filters are replaced). */
  const openJournal = (filters: Filters<Column>) => {
    reset();
    for (const [key, value] of Object.entries(filters)) setFilter(key as Column, value as Filters<Column>[Column]);
    setParams({ tab: 'journal' });
  };

  return (
    <>
      <PageHeader
        area="audit"
        title="Journal d’accès"
        subtitle="Chaque ouverture ou modification d’un dossier, chaque téléchargement et chaque connexion. Les patients y figurent sous forme de référence."
      />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value })} className="space-y-6">
        <TabsList>
          <TabsTrigger value="surveillance">Surveillance</TabsTrigger>
          <TabsTrigger value="journal">Journal</TabsTrigger>
        </TabsList>
        <TabsContent value="surveillance">
          <AuditSurveillance openJournal={openJournal} />
        </TabsContent>
        <TabsContent value="journal">
          <AuditJournal {...table} />
        </TabsContent>
      </Tabs>
    </>
  );
}
