import { ActivitySection } from '../../components/settings/ActivitySection';
import { AppearanceSection } from '../../components/settings/AppearanceSection';
import { FormulasSection } from '../../components/settings/FormulasSection';
import { GoogleCalendarSection } from '../../components/settings/GoogleCalendarSection';
import { GoogleMailSection } from '../../components/settings/GoogleMailSection';
import { PracticesSection } from '../../components/settings/PracticesSection';
import { ProfileSection } from '../../components/settings/ProfileSection';
import { SecuritySection } from '../../components/settings/SecuritySection';
import { PageHeader } from '../../components/shared/PageHeader';
import { LoadingSpinner } from '../../components/ui/loading-screen';
import { useActivity, useFormulas, useMe, usePractices } from '../../hooks/useMe';
import { useScrollToHash } from '../../hooks/useScrollToHash';
import { useAuthStore } from '../../stores/authStore';

/**
 * Settings: each change is saved by itself (see components/settings/autosave.tsx). The
 * activity, the practices and the prices only concern practitioners.
 */
export default function SettingsPage() {
  const isPractitioner = useAuthStore((s) => s.user?.role === 'PRATICIENNE');
  // « Envoyer par mail » without Gmail leads to #gmail, near the bottom
  useScrollToHash();
  const me = useMe();
  const activity = useActivity(isPractitioner);
  const practices = usePractices(isPractitioner);
  const formulas = useFormulas(isPractitioner);

  const queries = isPractitioner ? [me, activity, practices, formulas] : [me];
  const failed = queries.some((q) => q.isError);
  const loading = queries.some((q) => q.isPending);

  return (
    <>
      <PageHeader
        area="settings"
        title="Paramètres"
        subtitle="Vos changements sont enregistrés automatiquement"
      />
      {failed ? (
        <p role="alert" className="text-base text-destructive">
          Les paramètres ne se sont pas affichés. Vérifiez votre connexion, puis rechargez la page.
        </p>
      ) : loading || !me.data ? (
        <LoadingSpinner />
      ) : (
        <div className="space-y-6">
          <ProfileSection me={me.data} />
          {isPractitioner && activity.data && <ActivitySection activity={activity.data} />}
          {isPractitioner && practices.data && activity.data && (
            <PracticesSection practices={practices.data} country={activity.data.country} />
          )}
          {isPractitioner && formulas.data && <FormulasSection formulas={formulas.data} />}
          {isPractitioner && <GoogleCalendarSection email={me.data.email} />}
          {isPractitioner && <GoogleMailSection email={me.data.email} />}
          <SecuritySection me={me.data} />
          <AppearanceSection />
        </div>
      )}
    </>
  );
}
