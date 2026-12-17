# Envoi des factures par Gmail + courbe IMC dans Mesures — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La praticienne connecte Gmail une fois, puis envoie chaque facture patient (PDF joint) après relecture ; la facture garde la date du dernier envoi. Plus un graphique IMC dans l'onglet Mesures.

**Architecture:** Une connexion Gmail à part (`google_mail_connection`) calquée sur `GoogleCalendarConnection`, dans le module `google-calendar` (même client OAuth, même chiffrement). Le navigateur rend le PDF (comme aujourd'hui) et le poste en multipart à `POST /invoices/:id/send` ; l'API construit le MIME et appelle Gmail `users.messages.send`, puis pose `invoice.sent_at`.

**Tech Stack:** NestJS + Prisma (vitest), React + TanStack Query (vitest + Testing Library), `google-auth-library`, `@react-oauth/google`, multer (déjà installé).

**Spec:** `docs/superpowers/specs/2026-12-17-gmail-send-invoices-design.md`

## Global Constraints

- Tests : `npm test -- <fichiers>` dans `apps/api` ou `apps/frontend` ; `npm run typecheck`, `npm run lint` (npx ne marche pas).
- Portée Gmail : `https://www.googleapis.com/auth/gmail.send` seule (+ `openid email`).
- Le destinataire vient toujours du dossier patient côté API, jamais du navigateur.
- PDF ≤ 5 Mo et commence par `%PDF` ; objet ≤ 200 caractères sans `\r`/`\n` ; message ≤ 5 000 caractères.
- Chaque déconnexion (Gmail et agenda) ne révoque chez Google que si l'autre connexion n'existe pas.
- Journaux : ids seulement, rien de nominatif ni médical.
- Pas de nouvelle variable d'environnement : disponible quand `googleCalendar.enabled`.
- Factures payeur : pas de bouton d'envoi.
- Commits sans mention de Claude ; `[skip ci]` sur tous sauf le dernier.

## Review Focus

1. Objet ou nom de patient accentué (« Hélène », « Facture n° … ») : l'en-tête MIME doit rester lisible (RFC 2047) — test dans Task 2.
2. Google refuse le jeton à l'envoi (`invalid_grant`) : connexion marquée révoquée + message « reconnectez » — test dans Task 2.
3. Patient effacé ou sans e-mail, facture payeur, facture d'une autre praticienne : 400/404 sans envoi — tests Task 2.
4. Déconnecter l'agenda alors que Gmail est connecté : pas de `revokeToken` — test Task 1.
5. Erreur d'envoi dans la fenêtre : la fenêtre reste ouverte avec le message, le texte modifié n'est pas perdu — test Task 4.

---

### Task 1: Connexion Gmail (API) + colonne `sent_at`

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (model `GoogleMailConnection` → `google_mail_connection` : `id`, `userId` unique, `googleEmail`, `refreshTokenEncrypted`, `scopes String[]`, `connectedAt`, `revokedAt?`, `updatedAt` ; relation `User` cascade ; `Invoice.sentAt DateTime? @map("sent_at")`)
- Create: `apps/api/prisma/migrations/20261217120000_gmail_send/migration.sql`
- Create: `apps/api/src/modules/google-calendar/mail-connection.service.ts`, `mail-connection.service.spec.ts`, `google-mail.controller.ts`
- Modify: `connection.service.ts` (+ spec), `google-calendar.module.ts`, `apps/api/src/test/setup.ts` (`googleMailConnection` mock), `packages/types/src/index.ts`

**Interfaces:**
- Produces: `MAIL_SCOPE`; `MailConnectionService.status(userId): Promise<GoogleMailStatusDto>`, `.connect(userId, code)`, `.disconnect(userId)`, `.authorizedClient(userId): Promise<OAuth2Client | 'revoked' | null>`, `.markRevoked(userId)`. Type `GoogleMailStatusDto { enabled; connected; googleEmail: string | null; revoked }`. `InvoiceDto.sentAt: string | null`. Routes `GET|DELETE /me/google-mail`, `POST /me/google-mail/connect { code }` (même DTO que l'agenda, audités entité `google_mail`).

- [ ] Step 1: Tests `mail-connection.service.spec.ts` (même style que `connection.service.spec.ts`) : connect garde le jeton chiffré si compte = compte app et portée `MAIL_SCOPE` présente ; refuse un autre compte, une portée manquante, un refresh token absent (mêmes messages que l'agenda, « Gmail » au lieu de « l'agenda ») ; disconnect révoque si pas de `googleCalendarConnection`, ne révoque pas sinon, supprime toujours la ligne ; `authorizedClient` → null si désactivé, `'revoked'` si `revokedAt`.
- [ ] Step 2: Test dans `connection.service.spec.ts` : disconnect de l'agenda ne révoque pas quand `googleMailConnection.findUnique` rend une ligne.
- [ ] Step 3: Lancer `npm test -- mail-connection connection.service` → FAIL.
- [ ] Step 4: Schéma, migration (table + colonne ; `invoice_guard` inchangé), service, contrôleur, module, types, mock.
- [ ] Step 5: `npx prisma generate` via `npm run` équivalent du projet, puis tests → PASS ; `npm run typecheck`.
- [ ] Step 6: Commit `feat(gmail): connect gmail to send invoices [skip ci]`.

### Task 2: Envoi d'une facture (API)

**Files:**
- Create: `apps/api/src/modules/invoices/invoice-mail.ts` (+ `invoice-mail.spec.ts`)
- Modify: `invoices.controller.ts`, `invoices.service.ts` (+ spec), `invoices.module.ts` (import `GoogleCalendarModule`), `dto/invoice.dto.ts`

**Interfaces:**
- Consumes: `MailConnectionService.authorizedClient/markRevoked` (Task 1).
- Produces: `buildInvoiceMime({ from, to, subject, body, filename, pdf: Buffer }): string` (base64url du message) ; `InvoicesService.send(user, id, { subject, body }, pdf: Buffer)` → facture à jour ; route `POST /invoices/:id/send` multipart (`pdf`, `subject`, `body`), `@Audited({ action: UPDATE, entity: 'invoice', patientId: 'result:patientId' })`.

- [ ] Step 1: `invoice-mail.spec.ts` : le MIME décodé contient `To: <to>`, un `Subject: =?UTF-8?B?…?=` qui redonne « Facture n° 2026-0001 — Hélène », une partie `text/plain; charset=UTF-8` avec le message, une partie `application/pdf` nommée `facture-2026-0001.pdf` dont le base64 redonne le PDF.
- [ ] Step 2: `invoices.service.spec.ts` (`send`) : envoie via `client.request({ url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', method: 'POST', data: { raw } })` à l'e-mail du dossier patient et pose `sentAt` ; 400 « Ajoutez l'e-mail du patient » sans e-mail ou patient effacé ; 400 pour une facture payeur ; 404/403 d'une autre praticienne (via `assertOwner`) ; 400 « Connectez Gmail dans les réglages » si `authorizedClient` rend null ; `'revoked'` ou erreur `invalid_grant`/401 → `markRevoked` + 400 « Gmail a été déconnecté chez Google : reconnectez-le dans les réglages » ; 400 si le PDF ne commence pas par `%PDF`, objet avec retour à la ligne ou > 200, message > 5 000.
- [ ] Step 3: `npm test -- invoice-mail invoices.service` → FAIL.
- [ ] Step 4: Implémenter (`FileInterceptor('pdf', { limits: { fileSize: 5 * 1024 * 1024 } })`, DTO `SendInvoiceDto { subject; body }` avec class-validator). `From` = `googleEmail` de la connexion.
- [ ] Step 5: Tests → PASS ; `npm run typecheck` ; `npm run lint`.
- [ ] Step 6: Commit `feat(invoices): send an invoice from gmail [skip ci]`.

### Task 3: Réglages › Envoi des factures par Gmail (frontend)

**Files:**
- Create: `apps/frontend/src/hooks/useGoogleMail.ts`, `components/settings/GoogleMailSection.tsx` (+ `.test.tsx`)
- Modify: `pages/settings/SettingsPage.tsx` (sous `GoogleCalendarSection`, praticienne seulement)

**Interfaces:**
- Produces: `GOOGLE_MAIL = ['me','google-mail']`, `useGoogleMail(enabled?)`, `useConnectGoogleMail()`, `useDisconnectGoogleMail()`; section `id="gmail"` (ancre `/parametres#gmail` pour le bouton d'envoi).

- [ ] Step 1: Tests (calqués sur `GoogleCalendarSection.test.tsx`) : masquée si `enabled: false` ; « Connecter Gmail » envoie le code ; affiche l'adresse une fois connectée ; « Déconnecter » demande confirmation puis appelle DELETE ; alerte « reconnectez » si `revoked`.
- [ ] Step 2: FAIL → implémenter → PASS (`npm test -- GoogleMailSection`).
- [ ] Step 3: Commit `feat(settings): connect gmail for invoices [skip ci]`.

### Task 4: Bouton et fenêtre d'envoi (frontend)

**Files:**
- Modify: `components/invoices/SendInvoiceButton.tsx` (réécrit), `SessionInvoice.tsx`, `InvoicesTable.tsx`, `consultations/SessionEndDialog.tsx`, `lib/invoices.ts` (`useSendInvoice`), `SessionInvoice.test.tsx`
- Modify: `lib/invoice-mail.ts` → `invoiceMail({ invoice, patient, me }): { subject: string; body: string }` (mêmes textes qu'aujourd'hui) ; `invoice-mail.test.ts` adapté ; supprimer `invoiceMailUrl`.

**Interfaces:**
- Consumes: `useGoogleMail` (Task 3), `POST /invoices/:id/send` (Task 2), `invoicePdf(id, 'document')`.
- Produces: `useSendInvoice()` mutation `{ invoiceId, subject, body }` qui rend le PDF, poste un `FormData`, invalide `INVOICES`.

- [ ] Step 1: Tests `SessionInvoice.test.tsx` (« Envoyer par mail ») : pas de bouton pour une facture payeur ; patient sans e-mail → bouton désactivé « Ajoutez l'e-mail du patient » ; Gmail non connecté → lien vers `/parametres#gmail` ; connecté → la fenêtre montre `À`, objet et message préremplis modifiables, « facture-….pdf » ; « Envoyer » poste objet/message modifiés, toast « Facture envoyée à … », fenêtre fermée ; erreur API → message dans la fenêtre, texte modifié conservé ; `sentAt` → badge « Envoyée le 17/12 » et libellé « Renvoyer ».
- [ ] Step 2: FAIL → implémenter → PASS (`npm test -- SessionInvoice invoice-mail`), puis suite complète frontend, typecheck, lint.
- [ ] Step 3: Commit `feat(invoices): review and send an invoice from the app [skip ci]`.

### Task 5: Graphique IMC dans Mesures

**Files:**
- Modify: `packages/types/src/index.ts` et `apps/api/src/common/layout/patient-layout.ts` (bloc `{ id: 'bmi', title: 'IMC', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true }` après `weight`), `components/patient-file/MeasuresPanel.tsx` (+ test), tests de layout API qui listent les blocs.

- [ ] Step 1: Test `MeasuresPanel.test.tsx` : un adulte pesé avec taille → section « IMC » ; un enfant → pas de section « IMC ».
- [ ] Step 2: FAIL → bloc `bmi` (`available: bmiSeries(measurements).length > 0`, `MetricsChart measurements={bmiSeries(measurements)} events={lifeEvents} types={['BMI']}`) → PASS ; `npm test -- layout patient-file` dans l'API.
- [ ] Step 3: Commit `feat(mesures): bmi chart for adults`.

## Après les tâches

- Suites complètes : `apps/frontend` `npm test`, `apps/api` `npm test`, typecheck et lint des deux → exit 0.
