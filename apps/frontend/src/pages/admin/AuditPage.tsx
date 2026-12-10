import { AuditJournal } from '../../components/audit/AuditJournal';
import { AuditSurveillance } from '../../components/audit/AuditSurveillance';
import { PageHeader } from '../../components/shared/PageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useAuditFilters } from '../../hooks/useAuditFilters';

/**
 * Security monitoring and the journal of who read or changed what. Patients appear as
 * references only: the admin manages the app, not patients. The tab and the filters are in the
 * URL (`?tab=journal&userIds=…`), shared by both tabs: the journal shows what the dashboard counts.
 */
export default function AuditPage() {
  const audit = useAuditFilters();

  return (
    <>
      <PageHeader
        area="audit"
        title="Journal d’accès"
        subtitle="Chaque ouverture ou modification d’un dossier, chaque téléchargement et chaque connexion. Les patients y figurent sous forme de référence."
      />
      <Tabs value={audit.tab} onValueChange={audit.setTab} className="space-y-6">
        <TabsList>
          <TabsTrigger value="surveillance">Surveillance</TabsTrigger>
          <TabsTrigger value="journal">Journal</TabsTrigger>
        </TabsList>
        <TabsContent value="surveillance">
          <AuditSurveillance audit={audit} />
        </TabsContent>
        <TabsContent value="journal">
          <AuditJournal audit={audit} />
        </TabsContent>
      </Tabs>
    </>
  );
}
