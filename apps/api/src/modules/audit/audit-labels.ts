/** French labels of the journal for the CSV export (copy of apps/frontend/src/lib/audit.ts: the API cannot import the front). */
export const AUDIT_LABELS = {
  actions: {
    READ: 'Consultation',
    CREATE: 'Création',
    UPDATE: 'Modification',
    DELETE: 'Suppression',
    EXPORT: 'Téléchargement',
    LOGIN: 'Connexion',
    LOGIN_FAILED: 'Échec de connexion',
    LOGOUT: 'Déconnexion',
  } as Record<string, string>,
  entities: {
    patient: 'Dossier patient',
    consultation: 'Séance',
    measurement: 'Mesure',
    file_entry: 'Dossier médical',
    life_event: 'Événement de vie',
    gp_report: 'Compte rendu au médecin',
    document: 'Document',
    appointment: 'Rendez-vous',
    user: 'Compte',
    session: 'Session',
    preferences: 'Préférences d’affichage',
    security_signal: 'Signal de sécurité',
    audit_log: 'Journal d’accès',
    chart: 'Graphique',
  } as Record<string, string>,
};
