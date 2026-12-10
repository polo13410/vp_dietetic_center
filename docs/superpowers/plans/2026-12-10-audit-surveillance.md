# Surveillance du journal d'accès — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** ajouter au Journal d'accès un onglet « Surveillance ». Il calcule des signaux de sécurité, ajoute des statistiques et des graphiques cliquables vers le journal, un export CSV, la coupure immédiate des sessions et un bandeau d'accueil pour les admins.

**Architecture :**
- Tout est calculé à la lecture à partir de `audit_log`. Les agrégats sont faits en SQL (`$queryRaw` paramétré ou `groupBy`), puis repliés et évalués dans des fonctions TS pures, testées sans base.
- L'identifiant d'appareil voyage dans le cookie `__session`, puis dans le claim JWT `did`.
- Les acquittements sont des entrées du journal.

**Tech Stack :** NestJS, Prisma 6 et Postgres ; React, Vite, Tailwind, TanStack Query et recharts ; Vitest et Testing Library.

**Spec :** `docs/superpowers/specs/2026-12-10-audit-surveillance-design.md`

## Global Constraints

- Admin seulement : `@Roles(UserRole.ADMIN)` sur chaque route nouvelle.
- Jamais de nom ni de donnée de patient : une référence `#` + les 8 premiers caractères de l'id (`patientRef`).
- Une seule migration, additive, nommée `20261210120000_audit_surveillance` :
  - `AuditAction.LOGIN_FAILED` ;
  - `audit_log.device_id` + index `(user_id, created_at)` ;
  - `refresh_token.device_id` ;
  - `user.sessions_revoked_at`.
- Pas de nouvelle dépendance npm. Pas d'infra GCP en plus.
- Seuils fixes, dans `signal-rules.ts` :
  - fenêtre des signaux = 7 j ;
  - historique de référence = 90 j avant la fenêtre ;
  - historique minimal = 14 j ;
  - `failed_2fa` ≥ 3 en 60 min glissantes ;
  - `volume` > max(3 × pic horaire habituel, 20) ;
  - `two_networks` < 10 min, même famille IP ;
  - `off_hours` < 2 % ;
  - `device_mismatch` sur 24 h.
- Fuseau horaire : `Europe/Paris`. Réseau : IPv6 /64, IPv4 /24, en texte CIDR.
- Export CSV : 10 000 lignes au plus. Au-delà : 400 avec le message « L’export est limité à 10 000 lignes. Réduisez la période ou ajoutez un filtre. »
- Période des statistiques : de 1 à 366 jours.
- Commits sans ligne Co-Authored-By de Claude. `[skip ci]` sur chaque commit sauf le dernier de la branche.
- `ColumnFilter.tsx` n'est pas modifié.
- Textes de l'interface en français, avec l'apostrophe typographique `’` comme dans le reste de l'app.

**Décisions de plan (à vérifier par l'utilisateur), là où le design laisse la main au builder :**
- **Une seule entrée de lecture par ouverture.** Seule `GET /audit-logs/stats` est tracée `READ audit_log` ; la liste des signaux et l'historique ne le sont pas, puisqu'ils s'ouvrent avec elle.
- **L'onglet actif est dans l'URL (`?tab=journal`), mais pas les filtres.** Comme partout ailleurs dans l'app, les filtres vivent dans l'état de la page. Un clic sur le tableau de bord pose les filtres puis bascule l'onglet.
- **Le journal gagne une colonne « Appareil »** (triable, avec une liste à cocher). Il n'a pas de colonne « Réseau » : cliquer un réseau filtre sur ses adresses IP, avec le filtre IP existant.
- **La règle `csvCell` des factures** passe dans `common/csv.ts`, et les deux exports l'utilisent.

## Review Focus

1. **Cookie `__session` à l'ancien format** (un refresh token sans `.`) au moment du déploiement : la session doit continuer, et un `deviceId` est créé au rafraîchissement suivant. → test dans la tâche 3.
2. **`req.ip` en IPv4 « mappée »** (`::ffff:77.130.249.59`), ou IP nulle : la première est traitée comme de l'IPv4 (/24), la seconde comme le réseau « inconnu », qui n'est jamais un nouveau réseau. → test dans la tâche 2.
3. **Période ou utilisateur sans aucune activité** : pas de division par zéro. Si la période précédente vaut 0, Δ vaut `null` et l'écran affiche « — ». Les tableaux vides affichent un état vide. → tests dans les tâches 7 et 9.
4. **Un admin qui coupe ses propres sessions** : sa requête suivante reçoit 401, et l'app le renvoie à la connexion sans écran cassé. → test dans la tâche 3 (API) ; le front réutilise le traitement 401 existant.
5. **Acquitter un signal qui a quitté la fenêtre de 7 j**, ou une clé inventée : 404, aucune entrée écrite. → test dans la tâche 6.

---

### Task 1 : Migration

**Files :**
- Modify : `apps/api/prisma/schema.prisma`
- Create : `apps/api/prisma/migrations/20261210120000_audit_surveillance/migration.sql`

**Interfaces :**
- Produces : `AuditAction.LOGIN_FAILED` ; `AuditLog.deviceId: string | null` ; `RefreshToken.deviceId: string | null` ; `User.sessionsRevokedAt: Date | null`.

- [ ] **Step 1 :** ajouter au schéma :
  - `LOGIN_FAILED` à `enum AuditAction` ;
  - `deviceId String? @map("device_id")` à `AuditLog` et à `RefreshToken` ;
  - `sessionsRevokedAt DateTime? @map("sessions_revoked_at")` à `User` ;
  - dans `AuditLog`, remplacer `@@index([userId])` par `@@index([userId, createdAt])`.
- [ ] **Step 2 :** générer le SQL avec `pnpm --filter api exec prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script`. Le relire : il ne doit contenir que `ALTER TYPE … ADD VALUE`, des `ADD COLUMN` nullables, `DROP INDEX` et `CREATE INDEX`. L'écrire dans le fichier de migration.
- [ ] **Step 3 :** lancer `pnpm --filter api exec prisma generate && pnpm --filter api typecheck`. Attendu : aucune erreur.
- [ ] **Step 4 :** commit `feat(audit): migration for devices, failed sign-ins and session cut-off [skip ci]`.

### Task 2 : Appareil, réseau, cookie de session (fonctions pures)

**Files :**
- Create : `apps/api/src/modules/audit/device.ts`, `apps/api/src/modules/audit/device.spec.ts`

**Interfaces :**
- Produces :
  - `deviceLabel(userAgent: string | null | undefined): string` ;
  - `networkOf(ip: string | null | undefined): string | null` ;
  - `ipFamily(network: string): 4 | 6` ;
  - `parseSessionCookie(value: string | undefined): { deviceId?: string; refreshToken?: string }` ;
  - `sessionCookieValue(deviceId: string, refreshToken?: string): string`.

- [ ] **Step 1 : tests.**

```ts
expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome · Windows');
expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari · iPhone');
expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge · macOS');
expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox · Linux');
expect(deviceLabel('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome · Android');
expect(deviceLabel(null)).toBe('Inconnu');
expect(deviceLabel('curl/8.0')).toBe('Autre');
expect(networkOf('2a01:cb15:4fb:bc00:58d2:51f2:310a:12c5')).toBe('2a01:cb15:4fb:bc00::/64');
expect(networkOf('2a01:cb15:58d:900::1')).toBe('2a01:cb15:58d:900::/64');
expect(networkOf('77.130.249.59')).toBe('77.130.249.0/24');
expect(networkOf('::ffff:77.130.249.59')).toBe('77.130.249.0/24');
expect(networkOf(null)).toBeNull();
expect(ipFamily('77.130.249.0/24')).toBe(4);
expect(parseSessionCookie('dev-1.abc')).toEqual({ deviceId: 'dev-1', refreshToken: 'abc' });
expect(parseSessionCookie('abc')).toEqual({ refreshToken: 'abc' }); // old format, before this change
expect(parseSessionCookie('dev-1.')).toEqual({ deviceId: 'dev-1' }); // after sign-out
expect(parseSessionCookie(undefined)).toEqual({});
expect(sessionCookieValue('dev-1', 'abc')).toBe('dev-1.abc');
expect(sessionCookieValue('dev-1')).toBe('dev-1.');
```

- [ ] **Step 2 :** lancer `pnpm --filter api test device`. Attendu : FAIL (module absent).
- [ ] **Step 3 : implémenter.**
  - Navigateur, dans cet ordre : Edge (`Edg/`), Firefox, Chrome, Safari, sinon « Autre ».
  - OS : iPhone, iPad, Android, Windows, macOS, Linux.
  - IPv6 : développer `::`, garder les 4 premiers groupes sans zéros initiaux, puis ajouter `::/64`.
  - Le refresh token est hexadécimal : le premier `.` sépare donc sans ambiguïté.
- [ ] **Step 4 :** relancer. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): device label, network and session cookie helpers [skip ci]`.

### Task 3 : Appareil dans la session, échecs 2FA, coupure immédiate

**Files :**
- Modify :
  - `apps/api/src/modules/auth/auth.service.ts` (`login`, `refreshTokens`, `completeTwoFactor`, `devLogin`, nouvelle méthode `checkSecondFactor`) ;
  - `apps/api/src/modules/auth/auth.controller.ts` (`sendSession`, `twoFactor`, `refresh`, `logout`) ;
  - `apps/api/src/modules/auth/dev-login/dev-login.controller.ts` ;
  - `apps/api/src/modules/auth/strategies/jwt.strategy.ts` ;
  - `apps/api/src/modules/audit/audit.interceptor.ts` ;
  - `apps/api/src/modules/users/users.service.ts` et `users.controller.ts`.
- Test : les fichiers `*.spec.ts` voisins.

**Interfaces :**
- Consumes : la tâche 2.
- Produces :
  - `AuthService.login(user, ip?, ua?, sessionExpiresAt?, deviceId?)`, qui renvoie en plus `deviceId: string` (créé avec `randomUUID()` s'il est absent) ;
  - `AuthService.checkSecondFactor(userId: string, code: string): Promise<void>`, qui lève `UnauthorizedException(WRONG_CODE)` ;
  - `AuthService.completeTwoFactor(challengeToken, code, ip?, ua?, deviceId?)` ;
  - `AuthService.refreshTokens(rawToken, ip?, ua?)` : il reprend `stored.deviceId`, sinon en crée un ;
  - le claim JWT `did` ;
  - `req.user.deviceId?: string` ;
  - `res.locals.deviceId` ;
  - `UsersService.revokeSessions(id: string): Promise<{ id: string }>` ;
  - la route `POST /users/:id/revoke-sessions`.

- [ ] **Step 1 : tests.**
  - `sendSession` écrit le cookie `__session` = `<deviceId>.<refresh>` avec `maxAge` = 400 jours, et `res.locals.deviceId` = le deviceId.
  - `logout` réécrit `__session` = `<deviceId>.` au lieu de l'effacer, si un deviceId était présent.
  - `refresh` avec un cookie à l'ancien format (`abc`) réussit et pose un nouveau deviceId.
  - `login(user, …, 'dev-1')` signe `{ sub, email, role, did: 'dev-1' }` et crée le refresh token avec `deviceId: 'dev-1'`.
  - `completeTwoFactor` avec un mauvais code appelle `audit.log` avec `{ userId, action: 'LOGIN_FAILED', entity: 'session', ipAddress, userAgent, deviceId }`, puis lève `WRONG_CODE`.
  - `checkSecondFactor` avec un bon code TOTP passe ; il consomme un code de secours ; il lève `WRONG_CODE` sur un mauvais code. Il n'écrit rien dans le journal : c'est l'appelant qui trace.
  - `JwtStrategy.validate({ sub, iat, did })` lève 401 quand `Math.floor(user.sessionsRevokedAt / 1000) > iat`. Il renvoie `{ …user, deviceId: did }` sinon.
  - `revokeSessions` révoque les refresh tokens et pose `sessionsRevokedAt`, **y compris pour soi-même**.
  - Intercepteur : l'entrée porte `deviceId` = `req.user.deviceId`, sinon `res.locals.deviceId`, sinon `parseSessionCookie(req.cookies.__session).deviceId`.
- [ ] **Step 2 :** lancer `pnpm --filter api test auth users audit.interceptor`. Attendu : les nouveaux tests échouent.
- [ ] **Step 3 : implémenter.**
  - Sortir la vérification du code (TOTP, puis code de secours) de `completeTwoFactor` dans `checkSecondFactor`. Pendant l'enrôlement, `completeTwoFactor` garde sa propre branche (génération des codes de secours).
  - `AuditService` est global : l'injecter dans `AuthService`.
  - La route `revoke-sessions` porte `@Audited({ action: AuditAction.UPDATE, entity: 'session' })` et `@Roles(UserRole.ADMIN)`.
  - Mettre à jour les mocks des specs existantes.
- [ ] **Step 4 :** lancer `pnpm --filter api test && pnpm --filter api typecheck`. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(auth): device id in the session, failed 2FA logged, immediate session cut-off [skip ci]`.

### Task 4 : Journal — appareil, export CSV

**Files :**
- Create : `apps/api/src/common/csv.ts` (+ spec).
- Modify :
  - `apps/api/src/modules/invoices/invoice-rules.ts` (utilise `toCsv`) ;
  - `audit-query.dto.ts`, `audit.service.ts`, `audit.controller.ts` ;
  - `packages/types/src/index.ts` et `apps/api/src/common/table/table-sort.ts` (`audit` + `'device'`).

**Interfaces :**
- Produces :
  - `toCsv(lines: string[][]): string` : BOM, `;`, CRLF, règle `csvCell` actuelle ;
  - `AuditQuery.deviceIds?: string[]` ;
  - le tri `'device'` → `[{ deviceId: { sort: dir, nulls: 'last' } }, ...then]` ;
  - `findAll` ajoute `deviceLabel: string` à chaque ligne ;
  - `AuditService.devices(): Promise<{ id: string; label: string; user: string }[]>` ;
  - `AuditService.exportCsv(query: AuditQuery): Promise<string>` ;
  - les routes `GET /audit-logs/devices` et `GET /audit-logs/export` (`text/csv`, `Content-Disposition: attachment; filename="journal-acces-<YYYY-MM-DD>.csv"`, `@Audited({ action: EXPORT, entity: 'audit_log' })`).

- [ ] **Step 1 : tests.**
  - `toCsv([['a;b', '=1']])` vaut `'﻿"a;b";\'=1\r\n'`. Les tests CSV des factures passent toujours.
  - `findAll({ deviceIds: ['d1'] })` filtre sur `deviceId in`.
  - `auditOrder('device','asc')[0]` vaut `{ deviceId: { sort: 'asc', nulls: 'last' } }`.
  - `exportCsv` lève `BadRequestException` avec le message des contraintes quand `count` dépasse 10 000.
  - En-têtes du CSV : `Date;Utilisateur;Action;Sur;Dossier;Adresse IP;Réseau;Appareil`.
  - Une ligne patient affiche `#1a2b3c4d`, jamais l'id complet ni un nom.
  - La date est en ISO 8601 UTC.
  - Le test qui vérifie que les deux copies de `TABLE_SORT_KEYS` sont identiques passe.
- [ ] **Step 2 :** lancer les tests. Attendu : FAIL.
- [ ] **Step 3 : implémenter.**
  - DTO : `deviceIds` avec `@IsUUID('all', { each: true }) @ArrayMaxSize(50)`.
  - `exportCsv` réutilise la construction du `where` de `findAll`, à extraire dans `auditWhere(query)`.
  - Les libellés d'action et d'entité en français sont copiés dans un `AUDIT_LABELS` côté API. Le front a les siens, et l'API ne peut pas importer le front.
- [ ] **Step 4 :** relancer les tests, puis `typecheck`. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): device column, CSV export of the filtered journal [skip ci]`.

### Task 5 : Règles des signaux (fonctions pures)

**Files :**
- Create : `apps/api/src/modules/audit/signal-rules.ts`, `apps/api/src/modules/audit/signals.ts`, `apps/api/src/modules/audit/signals.spec.ts`.

**Interfaces :**
- Consumes : `deviceLabel`, `networkOf`, `ipFamily`.
- Produces :

```ts
export type SignalRule = 'failed_2fa' | 'volume' | 'new_device' | 'device_mismatch' | 'two_networks' | 'new_network' | 'off_hours' | 'account_change';
export type SignalLevel = 'high' | 'review' | 'info';
export interface SignalEvent { id: string; userId: string; action: AuditAction; entity: string; patientId: string | null; ipAddress: string | null; userAgent: string | null; deviceId: string | null; createdAt: Date }
export interface Baseline { firstSeen: Date | null; devices: Set<string>; labels: Set<string>; networks: Set<string>; hourlyPeak: number; hourOfWeekShare: number[] /* 168 parts, lundi 0 h = 0, Europe/Paris */ }
export interface Signal { key: string; rule: SignalRule; level: SignalLevel; userId: string; at: Date; from: Date; to: Date; value?: number; usual?: number; detail?: string }
export function evaluateSignals(events: SignalEvent[], baselines: Map<string, Baseline>): Signal[]
export const SIGNAL_LEVEL: Record<SignalRule, SignalLevel>
```

- [ ] **Step 1 : un test par règle, avec un cas qui déclenche et un cas juste sous le seuil.**
  - `failed_2fa` : 3 `LOGIN_FAILED` en 59 min → 1 signal `high`, de clé `failed_2fa:u1:<ISO 1er échec>`. 3 échecs étalés sur 61 min → aucun.
  - `volume` : 21 patients distincts dans la même heure, avec `hourlyPeak` 5 → signal `value: 21, usual: 5`. 20 patients → aucun, à cause du plancher. Avec `hourlyPeak` 10, 30 patients → aucun ; 31 → signal.
  - `new_device` : un `deviceId` absent de `baseline.devices` → `review`, `detail` = le libellé. Sans `deviceId`, un libellé absent de `labels` → signal. Utilisateur avec `firstSeen` à moins de 14 j de l'événement → aucun.
  - `device_mismatch` : même `deviceId` avec « Chrome · Windows » puis « Firefox · Linux » en 23 h → `review`. En 25 h → aucun.
  - `two_networks` : `77.130.249.59` puis `88.1.2.3` en 9 min → `info`. `77.130.249.59` puis `2a01:…` en 2 min → aucun (familles différentes).
  - `new_network` : réseau inconnu depuis un appareil connu → `info`. Réseau inconnu depuis un appareil inconnu → seulement `new_device`.
  - `off_hours` : une heure dont la part vaut 0,01 → `info`, une seule par (jour, heure). Part 0,02 → aucun.
  - `account_change` : `UPDATE` sur `user` → `info`, de clé `account_change:<id>`.
  - Évaluer deux fois les mêmes événements donne les mêmes clés.
- [ ] **Step 2 :** lancer `pnpm --filter api test signals`. Attendu : FAIL.
- [ ] **Step 3 : implémenter `evaluateSignals`.**
  - Grouper par utilisateur et trier par date.
  - `from` et `to` = la fenêtre utile au clic vers le journal : l'heure pour `volume`, le jour de l'événement pour les autres.
  - Heures de Paris via `Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', … })`.
- [ ] **Step 4 :** relancer. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): security signal rules [skip ci]`.

### Task 6 : Service des signaux, acquittement, historique

**Files :**
- Create : `apps/api/src/modules/audit/signals.service.ts` (+ spec), `apps/api/src/modules/audit/signal-ack.dto.ts`.
- Modify : `audit.module.ts` (importer `AuthModule`, avec `forwardRef` si Nest signale un cycle), `audit.controller.ts`.

**Interfaces :**
- Consumes : `evaluateSignals`, `AuthService.checkSecondFactor`.
- Produces :
  - `SignalsService.list(): Promise<(Signal & { acknowledged: boolean; user: { id; firstName; lastName } })[]>`, trié avec les `high`, puis les `review`, puis les `info`, et le plus récent d'abord ;
  - `SignalsService.count(): Promise<number>` : `high` + `review` non acquittés ;
  - `SignalsService.acknowledge(key: string, code: string | undefined, by: { id: string; deviceId?: string }, ip?: string, ua?: string): Promise<void>` ;
  - `SignalsService.history(from: string, to: string, page: number): Promise<{ data: …; meta }>` ;
  - les routes :
    - `GET /audit-logs/signals/count` : non tracée ;
    - `GET /audit-logs/signals` : non tracée ;
    - `POST /audit-logs/signals/ack` `{ key: string (≤ 300), code?: string (≤ 20) }` → 204 ;
    - `GET /audit-logs/signals/history?from&to&page`.

- [ ] **Step 1 : tests (Prisma mocké).**
  - Un signal dont la clé a un `UPDATE security_signal` dans le journal est `acknowledged: true` et n'est pas compté.
  - Acquitter une clé absente des signaux actuels → `NotFoundException`, rien d'écrit.
  - Acquitter un `review` sans code → `UnauthorizedException`.
  - Avec un mauvais code → `audit.log({ action: 'LOGIN_FAILED', entity: 'security_signal', entityId: key, … })`, puis 401.
  - Avec un bon code → `audit.log({ action: 'UPDATE', entity: 'security_signal', entityId: key, … })`.
  - Un `info` s'acquitte sans code.
  - `history` lit `entity = 'security_signal'`, ou `entity = 'session'` avec `action = 'UPDATE'`, sur la période, paginé à 20.
  - Toutes les routes refusent un non-admin (vérifier `@Roles` par réflexion, comme les specs existantes).
- [ ] **Step 2 :** lancer les tests. Attendu : FAIL.
- [ ] **Step 3 : implémenter.**
  - Événements : `findMany` sur 7 j, avec les seuls champs de `SignalEvent`.
  - Références, pour les seuls utilisateurs présents, sur [maintenant − 97 j, maintenant − 7 j) :
    - `deviceId` distincts, `userAgent` distincts → libellés, IP distinctes → réseaux ;
    - `firstSeen` = `min(createdAt)` sans borne ;
    - `hourlyPeak` : `$queryRaw` du max par heure de `count(distinct patient_id)` pour READ et EXPORT ;
    - `hourOfWeekShare` : `$queryRaw` qui groupe par `extract(isodow …)` et `extract(hour …)` `at time zone 'Europe/Paris'`.
  - L'acquittement est écrit par le service, et non par `@Audited` : l'`entityId` est dans le corps, et un échec doit aussi être tracé.
- [ ] **Step 4 :** relancer les tests, puis `typecheck`. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): signals, acknowledgement with 2FA code, history [skip ci]`.

### Task 7 : Statistiques

**Files :**
- Create : `apps/api/src/modules/audit/stats.ts` (repli pur, + spec), `apps/api/src/modules/audit/stats.service.ts` (+ spec), `apps/api/src/modules/audit/stats-query.dto.ts`.
- Modify : `audit.controller.ts`, `audit.module.ts`.

**Interfaces :**
- Produces : `GET /audit-logs/stats?from=YYYY-MM-DD&to=YYYY-MM-DD`, avec `@Audited({ action: READ, entity: 'audit_log' })`, qui renvoie :

```ts
interface AuditStats {
  period: { from: string; to: string; previousFrom: string; previousTo: string };
  totals: Record<'accesses' | 'patients' | 'exports' | 'logins' | 'failedLogins', { value: number; previous: number; delta: number | null }>;
  perDay: { day: string; counts: Partial<Record<AuditAction, number>> }[];   // every day of the period, zeros included
  heatmap: number[];                                                          // 168 cells, lundi 0 h = 0
  users: { id: string; name: string; accesses: number; patients: number; lastLogin: string | null;
           networks: { network: string; ips: string[]; accesses: number }[];
           devices: { id: string | null; label: string; accesses: number; firstSeen: string; lastSeen: string }[] }[];
  networks: { network: string; ips: string[]; users: { id: string; name: string }[]; accesses: number; firstSeen: string; lastSeen: string; isNew: boolean }[];
  topPatients: { ref: string; patientId: string; accesses: number; users: number }[];  // 10 max
}
```

- [ ] **Step 1 : tests du repli pur** (`foldStats(rows…)`).
  - `delta` = (value − previous) / previous, arrondi à l'entier en % ; `null` si `previous` vaut 0.
  - `perDay` remplit de zéros les jours sans activité.
  - Deux IP du même /64 forment un seul réseau, avec `ips` = les deux.
  - `isNew` est vrai quand `firstSeen` (toutes périodes) tombe dans la période.
  - `ref` = `#` + les 8 premiers caractères.
  - Une période vide donne des listes vides et des totaux à 0.
  - DTO : `to` < `from`, ou un écart de plus de 366 j → 400.
- [ ] **Step 2 :** lancer les tests. Attendu : FAIL.
- [ ] **Step 3 : implémenter.**
  - SQL, sur `dateRange(from, to)` et sur la période précédente de même durée :
    - totaux en un seul `$queryRaw` avec `count(*) FILTER (…)` ;
    - jour × action, et `isodow` × heure en `Europe/Paris` ;
    - (user, ip) → count ;
    - (user, deviceId, userAgent) → count, min, max ;
    - IP → `min(created_at)` sans borne ;
    - dernier LOGIN par user ;
    - top 10 des patients.
  - Repli dans `foldStats`. Le `patientId` complet ne sert qu'au clic vers le journal (filtre `patientRef`).
- [ ] **Step 4 :** relancer les tests, puis `typecheck`. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): period statistics [skip ci]`.

### Task 8 : Front — onglets, journal enrichi, export

**Files :**
- Modify : `apps/frontend/src/pages/admin/AuditPage.tsx` (devient la page à onglets), `apps/frontend/src/lib/audit.ts`, `AuditPage.test.tsx`.
- Create : `apps/frontend/src/components/audit/AuditJournal.tsx` (la table actuelle, déplacée).

**Interfaces :**
- Produces :
  - les types `AuditStats`, `SecuritySignal` et `SignalHistoryEntry` dans `lib/audit.ts`, aux formes des tâches 6 et 7 ;
  - `downloadAuditCsv(params: Record<string, unknown>): Promise<void>` ;
  - le libellé `LOGIN_FAILED` : « Échec de connexion », ton `danger` ;
  - les entités `security_signal` : « Signal de sécurité » et `audit_log` : « Journal d’accès » ;
  - `AuditPage` gère `?tab=surveillance|journal` (par défaut `surveillance`) et possède `useTableFilters<Column>()` ;
  - `openJournal(filters: Filters<Column>)`, passé à l'onglet Surveillance, pose les filtres et bascule sur `journal`.

- [ ] **Step 1 : tests.**
  - Les tests existants du journal passent, une fois l'onglet `?tab=journal` ouvert.
  - La colonne « Appareil » affiche `deviceLabel`. Son filtre envoie `deviceIds` (options = `GET /audit-logs/devices`).
  - « Exporter (CSV) » appelle `GET /audit-logs/export` avec les mêmes paramètres que la liste, sans `page` ni `limit`, et `responseType: 'blob'`.
  - Une erreur 400 affiche son message dans un toast.
- [ ] **Step 2 :** lancer `pnpm --filter frontend test AuditPage`. Attendu : FAIL.
- [ ] **Step 3 : implémenter.**
  - Utiliser `components/ui/tabs.tsx`.
  - Le tri `device` vient de la tâche 4.
- [ ] **Step 4 :** relancer les tests, puis `typecheck` et `lint`. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): tabs, device column and CSV export in the journal [skip ci]`.

### Task 9 : Front — onglet Surveillance

Avant d'écrire : lire les skills **dataviz** (graphiques, tuiles de chiffres, carte de chaleur) et **frontend-design** (mise en page). S'appuyer sur les composants existants : `Card`, `StatusBadge`, `Button`, `Dialog`, `EmptyState`, `LoadingSpinner`.

**Files :**
- Create, dans `apps/frontend/src/components/audit/` :
  - `AuditSurveillance.tsx` ;
  - `SignalList.tsx` ;
  - `AckDialog.tsx` ;
  - `StatTiles.tsx` ;
  - `ActivityChart.tsx` ;
  - `HourHeatmap.tsx` ;
  - `UsersPanel.tsx` ;
  - `NetworksPanel.tsx` ;
  - `TopPatients.tsx` ;
  - `SignalHistory.tsx` ;
  - `AuditSurveillance.test.tsx`.

**Interfaces :**
- Consumes : les routes des tâches 3, 6 et 7 ; `openJournal`.
- Produces : `<AuditSurveillance openJournal={…} />`.

- [ ] **Step 1 : tests.**
  - Choix de la période : 7 j, 30 j, 90 j, ou des dates. Les paramètres envoyés à `/audit-logs/stats` sont `from` et `to` au format `YYYY-MM-DD`.
  - Un signal `review` : « C'est moi » ouvre le dialogue de code. Valider envoie `POST /audit-logs/signals/ack {key, code}`. En cas de 401, le dialogue reste ouvert avec le message de l'API.
  - Un signal `info` s'acquitte sans dialogue.
  - « Déconnecter ses sessions » demande une confirmation, puis appelle `POST /users/:id/revoke-sessions`.
  - Clic vers le journal :
    - un utilisateur → `openJournal({ user: { type: 'enum', values: [id] } })` ;
    - un réseau → `{ ipAddress: { type: 'enum', values: ips } }` ;
    - une barre → `{ createdAt: { type: 'date', from: day, to: day } }` ;
    - un dossier → `{ patientId: { type: 'text', value: patientId } }` ;
    - « Voir dans le journal » d'un signal → utilisateur + `createdAt` sur le jour du signal ;
    - une case de la carte → `createdAt` = la période, avec le tri par date. C'est le choix laissé au builder.
  - Δ `null` affiche « — ».
  - Les infos et les signaux acquittés sont repliés au départ.
  - Une période vide affiche des états vides sans erreur.
- [ ] **Step 2 :** lancer les tests. Attendu : FAIL.
- [ ] **Step 3 : implémenter.**
  - `ActivityChart` : un `BarChart` recharts empilé par action, avec les couleurs des tons des badges. Valider la palette avec le validateur du skill dataviz.
  - `HourHeatmap` : une grille de 7 × 24 en CSS, sans recharts, avec intensité séquentielle et `aria-label` par case.
  - React Query : `staleTime` de 5 min. Après un acquittement ou une coupure, invalider `['audit-signals']`.
- [ ] **Step 4 :** relancer les tests, puis `typecheck` et `lint`. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): surveillance tab [skip ci]`.

### Task 10 : Bandeau d'accueil

**Files :**
- Create : `apps/frontend/src/components/audit/SignalsBanner.tsx` (+ test).
- Modify : `apps/frontend/src/pages/dashboard/DashboardPage.tsx`.

**Interfaces :**
- Consumes : `GET /audit-logs/signals/count`, `useIsRole('ADMIN')`.

- [ ] **Step 1 : tests.**
  - Un admin avec un compte de 2 voit « 2 signaux à vérifier », avec un lien vers `/admin/audit` ; avec 1 : « 1 signal à vérifier ».
  - Avec 0 : rien n'est rendu.
  - Un non-admin ne déclenche aucune requête (`enabled: false`).
- [ ] **Step 2 :** lancer les tests. Attendu : FAIL.
- [ ] **Step 3 :** implémenter. Placer le bandeau en tête de `DashboardPage`, avec un ton d'alerte cohérent avec les bandeaux existants de l'app.
- [ ] **Step 4 :** relancer les tests. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(audit): signals banner on the home page [skip ci]`.

### Task 11 : Vérification, captures, PR

- [ ] **Step 1 :** lancer `pnpm -r lint && pnpm -r typecheck && pnpm -r test`. Attendu : tout passe.
- [ ] **Step 2 : vérifier en vrai.** Lancer l'app en local (base de dev migrée, dev-login), puis :
  - générer de l'activité ;
  - se connecter avec un mauvais code 3 fois ;
  - vérifier le signal 🔴, l'acquittement par code, l'historique, l'export, et le clic vers le journal.
- [ ] **Step 3 :** faire les captures de l'onglet Surveillance, du dialogue de code et du bandeau d'accueil (navigateur intégré), hors du dépôt.
- [ ] **Step 4 :** dernier commit **sans** `[skip ci]`. Push de `feat/audit-surveillance`, puis PR vers `staging`. La description signale la migration, contient les captures, et précise : « ne pas déployer en prod sans relecture de la migration ».
