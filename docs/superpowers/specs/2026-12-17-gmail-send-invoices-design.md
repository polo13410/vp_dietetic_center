# Envoi des factures par Gmail, et courbe IMC dans Mesures

Date : 2026-12-17. Remplace l'envoi « onglet Gmail + PDF téléchargé » de la PR #98.

## Pourquoi

La seule utilisatrice (la praticienne) trouve trop long d'ouvrir Gmail, de glisser le PDF et
d'envoyer. L'app restant non validée par Google (choix du 2026-12-17), on accepte l'écran
« application non validée » comme pour l'agenda : elle autorise une fois l'envoi depuis son
Gmail, puis envoie chaque facture en deux clics, après relecture, et voit lesquelles sont parties.

## Objectifs

- Réglages : connecter / déconnecter « Envoi des factures par Gmail », indépendamment de l'agenda.
- Factures patient : « Envoyer par mail » ouvre une fenêtre de relecture (destinataire, objet,
  message modifiable, nom du PDF joint), puis « Envoyer » part depuis son Gmail avec le PDF joint.
- La facture garde la date du dernier envoi : badge « Envoyée le JJ/MM », bouton « Renvoyer ».
- Onglet Mesures : un graphique « IMC » (pesées d'adulte) à côté des autres.

## Non-objectifs

- Factures d'organisme (payeur) : pas de bouton, comme aujourd'hui.
- Pas d'envoi groupé, pas d'envoi automatique à l'émission, pas de suivi de lecture.
- Pas de modèle de message configurable dans les réglages (le message reste modifiable à chaque envoi).

## Anti-objectifs

- Un mail ne doit jamais partir sans qu'elle l'ait relu et validé.
- Le destinataire ne vient jamais du navigateur : l'API prend l'e-mail du dossier patient.
  Un appel trafiqué ne peut pas envoyer la facture ailleurs.
- Déconnecter Gmail ne doit pas couper l'agenda.
- Rien de médical ni de nominatif dans les journaux : ids seulement (règle du projet).

## Approches

1. **Connexion Gmail à part (retenue).** Nouvelle table à côté de `GoogleCalendarConnection`,
   même client OAuth, même chiffrement du jeton (`token-crypto.ts`), même fenêtre de consentement
   (`useGoogleLogin` en `auth-code`), portée `https://www.googleapis.com/auth/gmail.send` seule.
   Connexion et déconnexion indépendantes.
2. Élargir la connexion agenda à `gmail.send` : un seul jeton, mais l'envoi exigerait l'agenda et
   défaire l'un abîmerait l'autre. Écartée.
3. SMTP avec mot de passe d'application : pas d'écran Google, mais un secret à créer et coller,
   fragile et plus risqué. Écartée.

`gmail.send` est une portée « sensible » chez Google, pas « restreinte » : pas d'audit de
sécurité, le même écran « non validée » que pour l'agenda.

## Ce qui est décidé

### Serveur (apps/api)

- **Activation** : la fonction est disponible quand la synchro agenda est configurée
  (`googleCalendarConfig` : client secret + `TOKEN_ENCRYPTION_KEY`). Pas de nouvelle variable
  d'environnement ni d'infra.
- **Table `google_mail_connection`** : `userId` unique, `googleEmail`, `refreshTokenEncrypted`,
  `scopes`, `connectedAt`, `revokedAt`. Calquée sur `GoogleCalendarConnection`.
- **Connexion** (`POST /me/google-mail/connect` { code }) : mêmes règles que l'agenda — compte
  Google = compte de connexion à l'app, portée `gmail.send` cochée, refresh token présent
  (sinon même message « retirez l'accès sur myaccount.google.com/permissions »).
  `GET /me/google-mail` renvoie `{ enabled, connected, googleEmail, revoked }`.
- **Déconnexion** (`DELETE /me/google-mail`) : une révocation chez Google retire toute
  l'autorisation de l'app, l'autre connexion comprise. Règle symétrique (choix du constructeur,
  2026-12-17) : chaque déconnexion (Gmail **et** agenda, qui change donc) révoque chez Google
  seulement si l'autre connexion n'existe pas ; sinon elle oublie juste son jeton. Le test se fait
  directement en base (Prisma), sans dépendance entre les deux services.
- **Envoi** (`POST /invoices/:id/send`, multipart : `pdf` (fichier), `subject`, `body`) :
  - facture patient (pas payeur) de la praticienne, patient encore présent avec un e-mail ;
    sinon 400 avec un message clair (« Ajoutez l'e-mail du patient »…) ;
  - Gmail connecté et non révoqué, sinon 400 « Connectez Gmail dans les réglages » ;
  - `pdf` : PDF (commence par `%PDF`), 5 Mo au plus ; `subject` ≤ 200 caractères sans retour
    à la ligne ; `body` ≤ 5 000 caractères ;
  - MIME `multipart/mixed` (texte UTF-8 + pièce jointe nommée `invoiceFilename`), en-têtes
    encodés (RFC 2047) ; `To` = e-mail du dossier patient ; envoi par
    `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send` (`{ raw }` en base64url)
    avec le client OAuth autorisé (`client.request`, comme l'agenda) ;
  - Google refuse le jeton (`invalid_grant`, 401) : marquer la connexion révoquée, 400
    « Gmail a été déconnecté chez Google : reconnectez-le dans les réglages » ;
  - succès : `invoice.sent_at = now()`, réponse = la facture à jour ;
  - audité (`@Audited`, entité `invoice`, id de la facture seulement).
- **Colonne `invoice.sent_at`** (timestamptz, nullable) : le garde-fou `invoice_guard` ne la
  liste pas, donc elle reste modifiable ; vérifier par un test DB qu'une mise à jour de
  `sent_at` seule passe. `InvoiceDto.sentAt: string | null`.

### Navigateur (apps/frontend)

- **Réglages** : section « Envoi des factures par Gmail » sous Google Agenda, masquée si la
  fonction est désactivée ; « Connecter » (fenêtre Google, portée `openid email gmail.send`),
  adresse connectée, « Déconnecter » (confirmation), alerte si révoquée.
- **`SendInvoiceButton`** (remplace l'actuel, mêmes emplacements : `SessionInvoice`,
  `InvoicesTable`, `SessionEndDialog`, et l'onglet Factures du dossier s'il ne passe pas déjà
  par l'un d'eux) :
  - pas de bouton pour une facture payeur ;
  - libellé « Envoyer par mail », ou « Renvoyer » si `sentAt` ;
  - patient sans e-mail : bouton désactivé, info-bulle « Ajoutez l'e-mail du patient » ;
  - Gmail non connecté : le bouton mène aux réglages (section Gmail) ;
  - sinon ouvre la **fenêtre de relecture** : « À » (e-mail patient, non modifiable),
    « Objet » (modifiable), « Message » (textarea modifiable), « Pièce jointe : facture-….pdf » ;
    objet et message préremplis par `invoiceMailUrl` d'aujourd'hui, à transformer en
    `invoiceMail()` → `{ subject, body }` ;
  - « Envoyer » : rend le PDF (`invoicePdf(id, 'document')`), l'envoie, toast « Facture
    envoyée à … », ferme, rafraîchit les factures ; erreur : message de l'API dans la fenêtre,
    qui reste ouverte.
- **Badge** « Envoyée le JJ/MM » à côté du statut là où la facture est affichée (table, séance).
- **Supprimer** le chemin « onglet Gmail » : `invoiceMailUrl`, l'ouverture d'onglet, ses toasts
  et ses tests.

### Courbe IMC dans Mesures

- Nouveau bloc `bmi` dans `PATIENT_LAYOUTS` (onglet `mesures`, API + `@vp/types`), titre « IMC »,
  `available` si `bmiSeries(measurements)` n'est pas vide ; contenu `MetricsChart` avec
  `bmiSeries` et `types={['BMI']}`, les faits marquants comme le poids. Les dispositions déjà
  enregistrées gardent leurs blocs ; le nouveau s'ajoute comme le font les autres ajouts.

## Laissé au constructeur

- Structure exacte des modules Nest (module `google-mail` à part, ou dans `google-calendar`).
- Construction du MIME (à la main, pas de nouvelle dépendance pour ~30 lignes).
- Placement exact du badge et du bouton dans chaque vue.

## Action manuelle de l'utilisateur

Ajouter la portée `gmail.send` à l'écran de consentement OAuth du projet Google Cloud
(« Accès aux données »), sinon Google refuse de la proposer. Activer l'API Gmail dans le projet.
