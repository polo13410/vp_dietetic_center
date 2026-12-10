# Surveillance du journal d'accès — design

Date : 2026-12-10 · Branche : `feat/audit-surveillance` → PR dans `staging`

## Pourquoi

1. **Sécurité (ce lot).** Repérer au plus vite qu'un compte est utilisé par quelqu'un d'autre, pour couper ses accès. Être serein sur l'usage de l'app, aujourd'hui avec un seul utilisateur, demain avec plusieurs.
2. **Usage (lot ultérieur).** Voir les blocages et les pistes d'amélioration UX. Hors de ce lot : le journal ne trace que les accès aux données, pas la navigation.

## Objectifs

- Des **signaux** calculés par utilisateur, comparés à son propre historique, affichés dans un onglet « Surveillance » et dans un bandeau d'accueil pour les admins.
- Un **tableau de bord** sur une période : chiffres clés comparés à la période précédente, activité par jour, carte heures × jours, utilisateurs, réseaux, appareils, dossiers les plus consultés.
- **Tout est cliquable vers le journal** déjà filtré (utilisateur, réseau, jour, créneau, dossier).
- **Export CSV** du journal avec le tri et les filtres affichés.
- **Couper les accès** d'un utilisateur depuis un signal.
- L'usage de l'outil est lui-même tracé.

## Non-objectifs

- Pas d'alerte e-mail ni de notification push (option « B », lot séparé).
- Pas de géolocalisation des IP, pas d'écran de paramétrage des seuils, pas d'analyse UX.
- Pas d'adresse MAC : un navigateur ne la transmet pas.

## Anti-objectifs (échec même si « ça marche »)

- Des fausses alertes au quotidien : le bandeau serait vite ignoré.
- Un nom ou une donnée de santé de patient dans un graphique, un tableau ou un export. Les patients apparaissent seulement en référence `#1a2b3c4d`.
- Envoyer tout le journal au navigateur. Les agrégats sont calculés en SQL et les listes sont paginées ou bornées.
- De l'infra GCP en plus : ni cron ni service payant.

## Contraintes

- Admin seulement (`@Roles(UserRole.ADMIN)`).
- Données de santé : le journal ne garde que des ids, jamais de contenu.
- Coûts GCP frugaux (Cloud Run facturé à la requête).
- Une seule migration Prisma, additive, signalée dans la PR.
- `ColumnFilter.tsx` (texte libre, PR #85) est réutilisé tel quel.

## Approches envisagées

1. **Calcul à la lecture — retenue.** Les signaux et les agrégats sont des requêtes SQL sur `audit_log`, exécutées quand on ouvre la page ou le bandeau, avec un cache React Query de quelques minutes. Pas de table de signaux. C'est le moins de code, et un seuil changé s'applique aussi à l'historique. Le coût est négligeable au volume actuel, et les index `createdAt`, `(action, createdAt)` et `(userId)` existent déjà.
2. **Calcul à l'écriture** dans une table `security_signal` : bandeau instantané et point d'accroche des e-mails. Écartée pour l'instant : une table de plus, de la latence sur chaque requête auditée, et des seuils figés pour le passé. Le lot B pourra évaluer les deux signaux 🔴 à l'écriture.
3. **Tâche planifiée** (Cloud Scheduler) : écartée, car c'est de l'infra en plus et l'alerte arrive en retard.

L'utilisateur a choisi l'approche 1.

## Données

### Migration (additive)

- `enum AuditAction` + `LOGIN_FAILED`.
- `audit_log.device_id String?` + index `(userId, createdAt)`. Ce second index sert les requêtes par utilisateur sur une période ; s'il fait doublon avec l'index `userId` existant, l'index composite le remplace.
- `refresh_token.device_id String?`.
- `user.sessions_revoked_at DateTime?` : coupure immédiate (voir « Couper les accès »).

### Identifiant d'appareil

Firebase Hosting, devant l'API, ne transmet de façon garantie que le cookie `__session` (voir `auth.controller.ts`). Un cookie `__device` séparé serait perdu en staging et en prod. On procède donc ainsi (décision du concepteur) :

- **Dans le cookie.** L'identifiant voyage dans le cookie `__session`, qui contient désormais `<deviceId>.<refreshToken>`. Ce cookie n'est envoyé qu'à `/api/v1/auth/*`, ce qui couvre la connexion, le rafraîchissement et la déconnexion.
  - Le `deviceId` est un UUID aléatoire, créé à la première connexion s'il est absent. Il est ensuite conservé à chaque rotation du refresh token.
  - À la déconnexion, le cookie n'est pas effacé : il est réécrit avec le seul `<deviceId>`.
  - La durée de vie du cookie passe à 400 jours (le maximum accepté par Chrome). L'expiration du refresh token reste contrôlée côté serveur.
  - Un cookie à l'ancien format (sans point) est lu comme un refresh token seul, pour ne déconnecter personne au déploiement.
- **Dans le jeton.** Le `deviceId` est copié dans le jeton d'accès (claim `did`) et dans `refresh_token.device_id`. Chaque requête connaît donc son appareil sans cookie supplémentaire.
- **Dans le journal.** L'intercepteur d'audit recopie `req.user.deviceId` (ou, pour la connexion, celui du cookie) dans `audit_log.device_id`.
- Aucune donnée personnelle : c'est un identifiant de sécurité de comptes professionnels, sans bandeau de consentement.
- Les entrées anciennes n'ont pas de `deviceId`. On se rabat alors sur le libellé navigateur/OS.

### Libellé d'appareil

`userAgent` → « Chrome · Windows », « Safari · iPhone », etc. C'est une petite fonction sans dépendance, qui reconnaît les navigateurs et OS courants et renvoie « Autre » sinon. Le libellé est approximatif, puisque Chrome masque versions et modèles.

### Réseau

- IPv6 → préfixe /64 (`2a01:cb15:4fb:bc00::/64`).
- IPv4 → /24 (`77.130.249.0/24`).
- Le calcul se fait en SQL (`network(inet(ip_address))` avec `set_masklen`) ou en TS sur les IP distinctes. Le choix revient au builder ; dans tous les cas, l'API renvoie le réseau en texte CIDR.

### Échecs de connexion

`completeTwoFactor` écrit une entrée `LOGIN_FAILED` (entity `session`, avec utilisateur, IP, UA et appareil) avant de lever `WRONG_CODE`. Les cas `NOT_REGISTERED` (adresse inconnue) ne sont pas tracés : il n'y a pas d'utilisateur, et ce serait du bruit.

## Signaux

Les règles sont fixes dans le code, regroupées dans un seul fichier de constantes commentées. Elles sont évaluées sur les **7 derniers jours**, quelle que soit la période affichée. L'historique de référence couvre les **90 jours** précédant l'événement. Une règle « inhabituel » ne se déclenche que si l'utilisateur a au moins **14 jours** d'historique. Les heures sont en Europe/Paris.

| Clé | Règle | Niveau |
|---|---|---|
| `failed_2fa` | ≥ 3 `LOGIN_FAILED` en 1 h glissante pour un compte | 🔴 fort |
| `volume` | dossiers patients distincts (READ/EXPORT avec `patientId`) sur une heure civile > max(3 × pic horaire habituel sur 90 j, 20) | 🔴 fort |
| `new_device` | `deviceId` jamais vu sur ce compte en 90 j (ou, sans `deviceId`, libellé navigateur/OS jamais vu) | 🟠 à vérifier |
| `device_mismatch` | même `deviceId` vu avec deux libellés navigateur/OS différents en 24 h (jeton ou cookie copié sur une autre machine) | 🟠 à vérifier |
| `two_networks` | deux réseaux **de même famille** (IPv4/IPv4 ou IPv6/IPv6) pour un compte en moins de 10 min : un passage IPv4 ↔ IPv6 sur une même box est normal | info |
| `new_network` | réseau jamais vu sur ce compte, depuis un appareil connu | info |
| `off_hours` | activité dans une heure de la semaine dont la part de l'activité habituelle de l'utilisateur est < 10 % de celle de son heure la plus chargée | info |
| `account_change` | CREATE/UPDATE/DELETE sur l'entité `user` | info |

- **Identité d'un signal :** une clé stable `règle:userId:bucket` (le bucket est l'heure, le jour, l'appareil ou le réseau selon la règle), pour pouvoir l'acquitter.
- **Acquittement (« C'est moi »)** : c'est une entrée du journal, action `UPDATE`, entity `security_signal`, `entityId` = la clé. Les signaux acquittés sont masqués du bandeau et repliés dans l'onglet.
  - Pour un signal 🔴 ou 🟠, l'acquittement exige un **code 2FA valide** (application ou code de secours), vérifié par la logique TOTP existante. Ce choix vient de l'utilisateur : un voleur de session n'a généralement pas le téléphone.
  - Un mauvais code est tracé `LOGIN_FAILED` (entity `security_signal`) et compte pour `failed_2fa`.
  - Les infos s'acquittent sans code.
- **Historique des actions** (demandé par l'utilisateur) : une section « Historique » de l'onglet Surveillance liste, sur la période choisie, les acquittements, les échecs de code à l'acquittement et les coupures de sessions. Chaque ligne indique quand, qui a agi, sur quel signal ou quel compte, et depuis quel appareil et quel réseau. La liste est paginée. Elle est lue dans le journal lui-même : `entity` vaut `security_signal`, ou `session` avec `UPDATE`.
- **Couper les accès :** `POST /users/:id/revoke-sessions`, permis **y compris pour soi-même** (le cas d'un attaquant sur le compte du seul admin). L'action est auditée (`UPDATE`, entity `session`). Elle :
  - révoque tous les refresh tokens du compte ;
  - pose `user.sessions_revoked_at = now()`. `JwtStrategy.validate`, qui recharge déjà l'utilisateur à chaque requête, refuse alors tout jeton d'accès émis avant cette date (`iat`). La coupure est donc immédiate, au lieu d'attendre jusqu'à 15 min.

## API (module `audit`, tout en admin)

| Route | Rôle | Audit |
|---|---|---|
| `GET /audit-logs/signals/count` | nombre de signaux 🔴🟠 non acquittés (bandeau) | non tracé : appelé à chaque ouverture de l'app |
| `GET /audit-logs/signals` | les signaux sur 7 j, avec niveau, utilisateur, explication et mesures (valeur, habituel), plus l'indication « acquitté » | READ `audit_log` |
| `POST /audit-logs/signals/:key/ack` `{ code? }` | acquitter (code 2FA exigé pour 🔴🟠, 401 si faux) | UPDATE `security_signal` (ou LOGIN_FAILED) |
| `GET /audit-logs/signals/history?from&to&page` | historique des acquittements et des coupures | READ `audit_log` (avec stats, une seule entrée par ouverture de l'onglet) |
| `GET /audit-logs/stats?from&to` | chiffres clés de la période et de la précédente de même durée, activité par jour et par action, carte heure × jour de semaine, utilisateurs (accès, dossiers distincts, réseaux, appareils, dernière connexion), réseaux (utilisateurs, accès, 1re et dernière vue, nouveau ?), appareils par utilisateur, top 10 dossiers (référence, accès, utilisateurs) | READ `audit_log` |
| `GET /audit-logs/export.csv` + les filtres du journal | CSV trié et filtré, borné à 10 000 lignes (au-delà : 400 avec message) | EXPORT `audit_log` |
| `GET /audit-logs` | inchangé, plus un filtre `deviceIds[]` et un filtre `networks[]` (CIDR) | inchangé |
| `POST /users/:id/revoke-sessions` | couper les accès | UPDATE `session` |

- **Colonnes du CSV :** date (ISO), utilisateur (nom), action, sur, dossier (référence courte), IP, appareil (libellé), réseau. Pas de user-agent brut. En cas de formule (`=`, `+`, `-`, `@` en tête), la cellule est échappée.
- **Bornes des périodes :** 1 jour minimum, 366 jours maximum.

## Écran

La page « Journal d'accès » prend deux onglets : **Surveillance** (par défaut) et **Journal**. L'onglet actif et les filtres sont dans l'URL, pour qu'un clic du tableau de bord ouvre le journal filtré et que le bouton retour marche.

```
[ 7 j | 30 j | 90 j | dates… ]
Signaux à vérifier (2)          🔴/🟠 non acquittés, puis ▸ infos et acquittés repliés
  chaque signal : utilisateur · ce qui s'est passé · valeur vs habituel · quand
  [C'est moi] [Déconnecter ses sessions] [Voir dans le journal]
Chiffres clés : Accès · Dossiers distincts · Téléchargements · Connexions (dont échecs), Δ vs période précédente
Activité par jour (barres empilées par action)   |   Carte heures × jours
Utilisateurs (dépliables : appareils et réseaux)  |   Réseaux
Dossiers les plus consultés
Historique : acquittements (« C'est moi », code 2FA ok / refusé) et coupures de sessions
```

« C'est moi » sur un 🔴 ou un 🟠 ouvre une petite fenêtre qui demande le code de l'application d'authentification.

Clic vers le journal filtré :

| Élément cliqué | Filtre appliqué |
|---|---|
| utilisateur | utilisateur |
| réseau | réseau |
| appareil | appareil |
| barre | jour |
| case de la carte | jour de semaine + heure : le journal n'a pas ce filtre, donc on filtre sur la période et on trie par date (**à trancher par le builder** : un filtre `hourOfWeek` serait plus juste) |
| dossier | référence |
| signal | utilisateur + fenêtre du signal |

Autres éléments :
- **Onglet Journal :** la table actuelle, des colonnes « Appareil » et « Réseau » en plus, et un bouton « Exporter (CSV) ».
- **Bandeau d'accueil** (DashboardPage, admins seulement) : « N signaux à vérifier → Voir », caché à 0.
- **Graphiques :** `recharts` (déjà installé), en suivant le skill dataviz. Couleurs des actions = les tons des badges existants.

## Laissé au builder

- Le découpage SQL (`$queryRaw` paramétré ou Prisma `groupBy`) et le calcul du réseau en SQL ou en TS.
- La forme exacte des réponses JSON.
- Le détail visuel (skill frontend-design, composants existants `Card`, `StatusBadge`, `PageHeader`, `Pagination`).
- Le clic sur une case de la carte de chaleur (voir le tableau ci-dessus).

## Tests

- **API :**
  - chaque règle (cas qui déclenche, cas juste sous le seuil, historique < 14 j) ;
  - acquittement ;
  - échappement CSV et borne de 10 000 lignes ;
  - rôle non admin → 403 ;
  - entrées d'audit écrites (stats, export, ack, revoke) ;
  - `LOGIN_FAILED` sur mauvais code ;
  - cookie d'appareil posé puis recopié ;
  - libellé UA et réseau IPv4/IPv6.
- **Front :** les onglets, un clic qui filtre le journal, le bandeau masqué à 0, le bouton d'export.
- **Captures d'écran** de l'onglet Surveillance et du bandeau dans la PR.
