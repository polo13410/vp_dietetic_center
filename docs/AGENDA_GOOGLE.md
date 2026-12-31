# Lot 17 — Rendez-vous dans Google Agenda

> Plan d'implémentation, rédigé le 2026-11-29. **Codé le 2026-11-29** (branche `feat/google-calendar`), pas encore activé : voir [infra/terraform/README.md](../infra/terraform/README.md) § Google Calendar.
>
> Écarts avec le plan ci-dessous, décidés en codant :
> - pas de dépendance `@googleapis/calendar` : l'API Calendar est appelée avec `google-auth-library` (déjà là), qui rafraîchit le jeton d'accès ;
> - l'identifiant de l'événement est choisi par l'app (`vp` + uuid du rendez-vous) : un réessai après une réponse perdue ne crée jamais de doublon (Google répond 409, l'app met à jour) ;
> - le champ s'appelle `googleEventOwnerId` (praticienne dont l'agenda porte l'événement) ;
> - `GET /appointments/options?patientId=` dit au formulaire si l'agenda de la praticienne est connecté et donne l'e-mail du patient (champ `calendar`), pour proposer l'invitation, y compris à l'assistante ;
> - toute la synchro est coupée tant que `CALENDAR_SYNC_ENABLED` n'est pas `true` (variable Terraform `calendar_sync_enabled`).
>
> Ajouts après la recette du 2026-11-29 (titre et lieu de l'événement : voir § 3) :
> - ~~**choix de l'agenda**~~ : retiré le 2026-12-03, voir plus bas ;
> - **reconnexion** : ses rendez-vous à venir en échec repassent en attente, à renvoyer depuis les Paramètres.
>
> Changement du 2026-12-01 : **plus de Cloud Scheduler**. Appelé toutes les 10 min, moins que les ~15 min après lesquelles Cloud Run éteint une instance inactive, il gardait l'API allumée en permanence, pour un usage de quelques rendez-vous par jour. Ce que Google n'a pas pris reste `PENDING` (sans limite d'essais : `FAILED` ne veut plus dire qu'un accès retiré) et se renvoie à la main :
> - sur la fiche du rendez-vous, bouton **Renvoyer vers Google Agenda** (`POST /appointments/:id/calendar-sync`, praticienne ou assistante) ;
> - dans Paramètres › Google Agenda, bouton **Synchroniser mes rendez-vous** (`POST /me/google-calendar/sync`), qui remplace « Ajouter mes rendez-vous à venir » : ses rendez-vous en attente (avec les e-mails au patient, comme à l'enregistrement), puis ses rendez-vous à venir jamais envoyés (sans e-mail), dans la limite d'une minute. La section dit combien sont en attente (`pendingCount`).
>
> Changement du 2026-12-03 : **toujours l'agenda principal, et une couleur au choix**. Dans un agenda secondaire, Google fait de l'agenda lui-même l'organisateur : le patient recevait une invitation de `xxx@group.calendar.google.com`, peu rassurante. Désormais :
> - les rendez-vous vont toujours dans l'agenda principal (`calendarId = 'primary'`) : l'invitation vient de l'adresse Gmail de la praticienne. Plus de liste des agendas : la route `GET /me/google-calendar/calendars` et le droit `calendar.calendarlist.readonly` sont retirés (une connexion faite avec ce droit en plus continue de marcher) ;
> - à la place, Paramètres › Google Agenda propose la **couleur des rendez-vous** : une des 11 couleurs d'événement de Google (Lavande, Sauge, Raisin, Flamant rose, Banane, Mandarine, Paon, Graphite, Myrtille, Basilic, Tomate), ou celle de l'agenda. `PATCH /me/google-calendar { colorId: "1".."11" | null }`, gardée dans `GoogleCalendarConnection.colorId` et envoyée comme `colorId` de l'événement. Elle vaut pour les rendez-vous envoyés ensuite (créés ou modifiés) : les événements déjà dans Google ne sont pas renvoyés pour une couleur, ce qui pourrait écrire aux patients ;
> - migration `20261203100000_calendar_primary_color` : `calendar_id = 'primary'` partout, et les rendez-vous à venir (non annulés) dont l'événement est dans un autre agenda repassent `PENDING`. « Synchroniser mes rendez-vous » les déplace dans l'agenda principal (`events.move` puis mise à jour, **les deux avec `sendUpdates: 'none'`** : le patient a déjà son invitation). Les rendez-vous passés restent où ils sont ; un événement passé annulé est supprimé dans l'agenda qui le porte (`googleCalendarId`).
> Changement du 2026-12-05 : **autorisation `calendar.events.owned` au lieu de `calendar.events`**. Elle se limite aux événements des agendas dont la praticienne est propriétaire, agenda principal compris : création, modification, suppression et déplacement (`events.insert`, `patch`, `delete`, `move`), avec l'invitation au patient. Elle ne donne plus accès aux agendas partagés avec elle, dont l'app n'a pas besoin. C'est l'autorisation la plus étroite qui garde l'agenda principal (`calendar.app.created` ne donne que les agendas secondaires créés par l'app, écartés le 2026-12-03). Une connexion faite avant avec `calendar.events` continue de marcher : l'autorisation n'est vérifiée qu'à la connexion, et `calendar.events` couvre `calendar.events.owned`.
> Objectif : chaque rendez-vous saisi dans l'app (par la praticienne ou l'assistante) apparaît dans le Google Agenda de la praticienne (le compte Google avec lequel elle se connecte), et le patient reçoit l'invitation par e-mail.

---

## 1. Périmètre

**Dans le lot**

- Synchro dans un seul sens : app → Google Agenda. L'app reste la source de vérité.
- Création, modification (date, durée, lieu, type, patient) et annulation d'un rendez-vous → création, mise à jour et suppression de l'événement Google.
- Invitation au patient (`attendees` + `sendUpdates=all`) si une case est cochée et que le patient a un e-mail. Google envoie aussi les mises à jour et l'annulation.
- Suppression définitive d'un patient archivé (`POST /patients/:id/purge`) : les événements de tous ses rendez-vous, passés et à venir, sont supprimés **avec `sendUpdates: 'none'`** — aucun e-mail d'annulation au patient, dont les données viennent d'être effacées. Trois essais par événement ; un événement qui reste (Google injoignable, accès retiré) est signalé par `cleanupPending: true` dans la réponse, sans relance automatique.
- Connexion et déconnexion du Google Agenda dans Paramètres, pour les praticiennes seulement.
- Réessai automatique quand Google ne répond pas, et un statut visible sur le rendez-vous.

**Hors lot (plus tard, si besoin)**

- Lire Google Agenda pour bloquer les créneaux déjà pris (synchro dans les deux sens).
- Ramener dans l'app un événement déplacé ou supprimé directement dans Google.
- Lien Google Meet automatique pour les rendez-vous en visio (facile à ajouter : `conferenceData`, voir § 9).

## 2. Décisions à valider avant de coder

1. **Comptes Gmail perso (décidé le 2026-11-29)**, donc écran de consentement **External**. `calendar.events.owned` (avant le 2026-12-05 : `calendar.events`) est une autorisation **sensible** :
   - en mode « Testing », le refresh token **expire au bout de 7 jours** : à exclure ;
   - **retenu** : passer l'app en **« In production » sans validation**. Google tolère une app non validée tant qu'elle sert un usage personnel : moins de 100 utilisateurs, tous connus de nous. Les jetons n'expirent pas. En contrepartie, chaque praticienne voit **une fois** l'écran « Google n'a pas validé cette application » quand elle connecte son agenda (« Paramètres avancés » → « Continuer »). La connexion à l'app (openid/email) n'est pas touchée : l'autorisation de l'agenda est demandée à part, dans Paramètres ;
   - plus tard, si l'app s'ouvre à d'autres cabinets : demander la validation Google (page de confidentialité publique sur un domaine vérifié, vidéo de démo, quelques jours à quelques semaines). Rien à changer dans le code.
2. **Titre de l'événement.** Il est visible par le patient **et** par la praticienne. **Décidé le 2026-12-31** (avant : la praticienne d’abord) : `Consultation - {Prénom Nom patient} - {Prénom Nom praticienne}`, le même qu'il soit invité ou non (plus clair pour tout le monde).
3. **Case « Envoyer l'invitation au patient »** : cochée par défaut si le patient a un e-mail ? Proposition : oui, avec un réglage par praticienne pour changer ce défaut.
4. **Rendez-vous existants à la connexion** : les importer dans Google (rendez-vous futurs, **sans** envoyer d'invitation) ? Proposition : oui, avec un bouton « Ajouter mes rendez-vous à venir ».

## 3. Contenu de l'événement

| Champ Google                  | Valeur                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `summary`                     | voir décision 2                                                                                            |
| `start` / `end`               | `startAt` / `endAt`, `timeZone: Europe/Paris`                                                              |
| `location`                    | adresse du cabinet (`address, zipCode city`) en présentiel, **sans son nom** (un repère à elle, « cab 1 ») ; vide sinon |
| `description`                 | uniquement pratique : « Rendez-vous par téléphone » / « en visio », téléphone du cabinet. **Jamais** le motif (`reason`), la formule ni rien de médical |
| `attendees`                   | `[{ email: patient.email }]` si invitation, sinon vide                                                     |
| `extendedProperties.private`  | `{ appointmentId }` : visible seulement dans l'agenda de la praticienne                                     |
| `reminders`                   | réglages par défaut de l'agenda                                                                             |
| `colorId`                     | couleur choisie dans les Paramètres (`"1"`..`"11"`), absent : couleur de l'agenda                           |
| `guestsCanModify` / `guestsCanInviteOthers` | `false`                                                                                       |

RGPD : l'événement passe par Google, comme les e-mails de la praticienne. À ajouter au registre des traitements et à l'information patient. Rien de médical ne sort de l'app.

## 4. Modèle de données (migration Prisma)

```prisma
/// Google Agenda d'une praticienne (lot 17)
model GoogleCalendarConnection {
  id                    String    @id @default(uuid())
  userId                String    @unique @map("user_id")
  googleEmail           String    @map("google_email")
  /// Toujours "primary" depuis le 2026-12-03
  calendarId            String    @default("primary") @map("calendar_id")
  /// Couleur des événements ("1".."11"), null : celle de l'agenda (2026-12-03)
  colorId               String?   @map("color_id")
  /// Refresh token chiffré (AES-256-GCM : iv.tag.ciphertext en base64)
  refreshTokenEncrypted String    @map("refresh_token_encrypted")
  scopes                String[]
  /// Invitation cochée par défaut sur un nouveau rendez-vous
  inviteByDefault       Boolean   @default(true) @map("invite_by_default")
  connectedAt           DateTime  @default(now()) @map("connected_at")
  /// Rempli quand Google refuse le jeton (invalid_grant) : à reconnecter
  revokedAt             DateTime? @map("revoked_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@map("google_calendar_connection")
}

enum CalendarSyncStatus {
  NONE      // praticienne non connectée, ou rien à faire
  PENDING   // à envoyer ou à réessayer
  SYNCED
  FAILED    // abandon après N essais, ou jeton révoqué
}
```

Sur `Appointment` :

```prisma
  invitePatient     Boolean            @default(false) @map("invite_patient")
  googleEventId     String?            @map("google_event_id")
  /// Agenda où vit l'événement (pour le supprimer si la praticienne change)
  googleCalendarOwnerId String?        @map("google_calendar_owner_id")
  calendarSyncStatus CalendarSyncStatus @default(NONE) @map("calendar_sync_status")
  calendarSyncAttempts Int             @default(0) @map("calendar_sync_attempts")
  calendarSyncError String?            @map("calendar_sync_error")
  calendarSyncedAt  DateTime?          @map("calendar_synced_at")

  @@index([calendarSyncStatus])
```

`reminderSentAt` ne sert plus depuis le lot 14 (plus d'envoi d'e-mails). On le laisse pour l'instant : les rappels viennent maintenant de Google Agenda chez le patient.

## 5. API (NestJS)

### 5.1 Configuration et secrets

- `GOOGLE_CLIENT_SECRET` : secret `<env>-google-oauth-client-secret` dans Secret Manager (bootstrap + Terraform, comme `<env>-google-oauth-client-id`). Un client OAuth par environnement depuis le 2026-12-01 : celui de prod est dans un projet Google Cloud à part, publié et vérifié (voir [infra/terraform/README.md](../infra/terraform/README.md) § OAuth clients).
- `TOKEN_ENCRYPTION_KEY` : 32 octets en base64, secret `${env}-token-encryption-key`. L'API refuse de démarrer en production s'il manque (même règle que `JWT_SECRET`).
- `CALENDAR_SYNC_ENABLED` : désactive tout (dev, tests, panne).
- `configuration.ts` : `google.clientSecret`, `google.calendarSyncEnabled`, `crypto.tokenKey`.
- Dépendance : `@googleapis/calendar` (client léger, pas tout `googleapis`).

### 5.2 Module `google-calendar`

```
apps/api/src/modules/google-calendar/
  google-calendar.module.ts
  google-calendar.controller.ts   # /me/google-calendar
  connection.service.ts           # OAuth, chiffrement, révocation
  calendar-sync.service.ts        # appointment → événement
  event-mapper.ts                 # fonction pure Appointment → Schema$Event (testée seule)
  token-crypto.ts                 # AES-256-GCM
```

**Routes**

| Méthode  | Route                                   | Qui                 | Rôle                                                                 |
| -------- | --------------------------------------- | ------------------- | -------------------------------------------------------------------- |
| `GET`    | `/me/google-calendar`                   | praticienne         | `{ connected, googleEmail, inviteByDefault, revoked, colorId, pendingCount }` |
| `POST`   | `/me/google-calendar/connect`           | praticienne         | `{ code }` → échange, vérifie l'adresse, chiffre, enregistre          |
| `PATCH`  | `/me/google-calendar`                   | praticienne         | `{ inviteByDefault?, colorId?: "1".."11" \| null }`                  |
| `DELETE` | `/me/google-calendar`                   | praticienne         | révoque le jeton chez Google, supprime la connexion                  |
| `POST`   | `/me/google-calendar/sync`              | praticienne         | renvoie ses `PENDING`, puis ajoute ses rendez-vous futurs jamais envoyés (sans invitation) |
| `POST`   | `/appointments/:id/calendar-sync`       | praticienne, assistante | renvoie un rendez-vous `PENDING`                                 |

**Connexion (`connect`)**

1. `OAuth2Client(clientId, clientSecret, 'postmessage').getToken(code)`.
2. Vérifier que l'id_token renvoyé a `email == user.email` : on veut **le** compte avec lequel elle se connecte, pas un autre.
3. Vérifier que `scope` contient `https://www.googleapis.com/auth/calendar.events.owned`. Sinon, 400 « Autorisez l'accès à l'agenda ».
4. Pas de `refresh_token` (déjà accordé avant) → 400 et le front relance avec `prompt: 'consent'`.
5. Chiffrer et faire un upsert, `revokedAt = null`. Enregistrer l'action dans le journal d'audit (`audit` existe déjà).

### 5.3 Synchro

Point d'entrée unique : `CalendarSyncService.sync(appointmentId)`. Il est idempotent : il lit l'état en base et en déduit l'action.

```
connexion de la praticienne absente/révoquée → NONE (ou FAILED si révoquée), fin
status == CANCELLED            → events.delete (sendUpdates = all si invité) ; googleEventId = null
googleCalendarOwnerId ≠ practitionerId et googleEventId → delete dans l'ancien agenda, puis create
googleEventId vide             → events.insert
sinon                          → events.patch
404/410 sur patch              → insert (l'événement a été supprimé à la main dans Google)
invalid_grant                  → connexion.revokedAt = now, FAILED
5xx / 429 / réseau             → PENDING, attempts++ (renvoyé à la main)
```

- `sendUpdates` : `all` si `invitePatient && patient.email`, sinon `none`. Au backfill, toujours `none`.
- COMPLETED / NO_SHOW : on ne touche pas à l'événement.
- Seuls les champs qui changent l'événement déclenchent une synchro (date, durée, type, cabinet, patient, praticienne, statut annulé, invitation). Modifier la note `reason` n'envoie rien au patient.

**Quand ça tourne (Cloud Run)**

- Dans `AppointmentsService.create / update / remove` : après l'écriture en base, passer en `PENDING` (même transaction), puis `await sync(id)` avec un timeout de 5 s, dans un `try/catch`. **Une erreur Google ne fait jamais échouer la requête.** Le rendez-vous est renvoyé avec son `calendarSyncStatus`.
- On attend la réponse plutôt que de lancer en tâche de fond : sur Cloud Run, le CPU est coupé après la réponse.
- Aucune tâche de fond : ce qui reste `PENDING` est renvoyé depuis l'app (fiche du rendez-vous, ou Paramètres). Rien ne réveille l'API en dehors de son utilisation.
- L'API est facturée à la requête (`cpu_idle = true`) : rien ne tourne après la réponse (l'entrée d'audit est écrite avant).

### 5.4 Ce qui change ailleurs

- `CreateAppointmentDto` / `UpdateAppointmentDto` : `invitePatient?: boolean`. Si `true` et que le patient n'a pas d'e-mail → 400 « Ajoutez l'e-mail du patient pour lui envoyer l'invitation ».
- `APPOINTMENT_INCLUDE` / réponse : `calendarSyncStatus`, `invitePatient` (pas `googleEventId`).
- `packages/types` : types partagés.
- Patient : si son e-mail change et qu'il a des rendez-vous futurs avec invitation → les repasser en `PENDING`.
- Suppression d'un compte utilisateur : la connexion part en cascade ; révoquer le jeton avant.

## 6. Frontend

- **Paramètres → nouvelle section « Google Agenda »** (`components/settings/GoogleCalendarSection.tsx`, praticienne seulement) :
  - non connecté : texte court (ce qui est envoyé, ce qui ne l'est jamais) et bouton **Connecter mon Google Agenda** ;
  - `useGoogleLogin({ flow: 'auth-code', scope: 'https://www.googleapis.com/auth/calendar.events.owned', hint: user.email })` de `@react-oauth/google`, qui est déjà utilisé pour la connexion ; puis `POST /me/google-calendar/connect` ;
  - connecté : adresse, interrupteur « Inviter le patient par défaut », bouton « Ajouter mes rendez-vous à venir », bouton **Déconnecter** ;
  - révoqué : bandeau « Reconnectez votre Google Agenda » (affiché aussi sur l'Agenda).
- **Formulaire de rendez-vous** (`components/appointments`) : case « Envoyer l'invitation à {email} ». Elle est désactivée avec « pas d'e-mail » si le patient n'en a pas, et cachée si la praticienne n'est pas connectée. Elle est aussi proposée à l'assistante : c'est l'agenda de la praticienne qui est utilisé.
- **Agenda / détail du rendez-vous** : petite icône d'état (synchronisé / en attente / échec, avec infobulle). En attente, bouton « Renvoyer vers Google Agenda ».
- Tests : section Paramètres (états), case du formulaire (avec ou sans e-mail).

## 7. Infra

- Google Cloud Console : activer **Google Calendar API**. Écran de consentement : ajouter l'autorisation `calendar.events.owned` et vérifier que l'app est en **« In production »**, pas en « Testing » (décision 2.1). Client OAuth web : vérifier les origines JavaScript autorisées (le flux popup `postmessage` n'a pas besoin d'URI de redirection).
- `infra/bootstrap` : secrets `${env}-google-oauth-client-id`, `${env}-google-oauth-client-secret` et `${env}-token-encryption-key`.
- `infra/terraform` : variables d'environnement Cloud Run (`secret_key_ref`), `CALENDAR_SYNC_ENABLED`. (Le job Cloud Scheduler prévu ici a été retiré le 2026-12-01.)
- `docs/PLAN.md` § 8 : nouvelles variables d'environnement.

## 8. Découpage (une branche depuis `staging`, un commit par étape)

1. `feat(api): chiffrement des jetons et config Google Agenda`. Ajoute `token-crypto.ts` + tests, la config et la vérification au démarrage.
2. `feat(db): connexion Google Agenda et statut de synchro des rendez-vous`. Migration + seed.
3. `feat(api): connexion et déconnexion du Google Agenda`. Routes `/me/google-calendar`, audit, tests (client Google simulé).
4. `feat(api): synchro des rendez-vous vers Google Agenda`. `event-mapper` (tests unitaires sur tous les cas), `CalendarSyncService` (tests de la table de décision § 5.3), branchement dans `AppointmentsService`, `invitePatient`.
5. `feat(api): réessai des synchros et import des rendez-vous à venir`. Route interne + backfill.
6. `feat(frontend): section Google Agenda dans les Paramètres`.
7. `feat(frontend): invitation du patient et état de synchro sur les rendez-vous`.
8. `feat(infra): secrets, Cloud Scheduler et variables Google Agenda`.
9. `docs: Google Agenda (PLAN.md, REFONTE.md)`.

Recette sur staging avec un vrai compte : créer, déplacer, changer de cabinet, annuler (le patient de test reçoit invitation, mise à jour, annulation) ; révoquer l'accès depuis myaccount.google.com (le bandeau apparaît, le rendez-vous est quand même enregistré) ; couper le réseau vers Google (`PENDING`, puis renvoyé avec le bouton de la fiche ou des Paramètres).

## 9. Risques et points ouverts

- **App non validée par Google** : l'écran d'avertissement à la connexion de l'agenda peut inquiéter. Il faut prévenir Valérie et mettre une phrase dans la section Paramètres. Si Google change sa tolérance pour l'usage personnel, il faudra demander la validation.
- Le patient peut **répondre « non »** à l'invitation. Lire sa réponse (`responseStatus`) serait utile, mais demande soit un webhook Google (`events.watch`), soit de relire régulièrement l'agenda. À faire plus tard.
- Le patient voit l'adresse e-mail Google de la praticienne (c'est elle qui organise). Un agenda secondaire « cabinet » ne convient pas : Google en fait l'organisateur et l'invitation vient alors de `xxx@group.calendar.google.com` (essayé puis retiré le 2026-12-03). Une adresse « cabinet » demanderait un vrai compte Google du cabinet.
- Visio : ajouter `conferenceData.createRequest` (Google Meet) quand `type == VIDEO`. Petit ajout au mapper, à décider avec Valérie.
