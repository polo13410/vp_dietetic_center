# Facture par mail, courbe de l'enfant, IMC et taille au récapitulatif — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A « Envoyer par mail » button on patient invoices (Gmail compose tab + PDF download), a clearer title for the child BMI chart, and Poids · IMC · Taille pills on the recap's chart.

**Architecture:** Frontend only, plus the layout title in the API's/types' `PATIENT_LAYOUTS`. The mail is a pure URL builder plus one button component reused at three places. The recap reuses `MetricsChart`'s existing pills, fed with a derived BMI series from the measure timeline (`figures.bmi` per weight, already served).

**Tech Stack:** React 19, TanStack Query, Recharts, Vitest + Testing Library (`npm test` in `apps/frontend`), Jest in `apps/api`.

**Spec:** `docs/superpowers/specs/2026-12-17-invoice-email-recap-curves-design.md`

## Global Constraints

- No new dependency, no new Google scope, no API endpoint.
- Mail copy exactly: subject `Facture n° <number>` / `Avoir n° <number>`; body `Bonjour <Prénom>,\n\nVeuillez trouver ci-joint la facture de votre séance du <date longue>.\n\nBien cordialement,\n<Prénom Nom>` (`l’avoir` instead of `la facture` for a credit note).
- Toast after the click: `Le PDF est téléchargé : glissez-le dans le mail`.
- Nothing medical in the mail (no formula label, no amount).
- Child chart title: `IMC de l’enfant selon l’âge`, description `Courbes de référence IOTF, avant 18 ans`. Block id stays `corpulence`.
- Recap BMI points: only weights whose `figures.bmi` is set and `figures.minor` is false. Height pill: only when `heightChanges(measurements)`.
- Spec correction: `PrepareInvoiceDialog` issues **payer** invoices, so it gets no button (payers have no e-mail — non-goal).

## Review Focus

- Pop-up blocker: the tab must be opened synchronously in the click handler, before any `await` → Task 2 test asserts `window.open` is called before the PDF promise resolves.
- PDF or patient fetch fails after the tab opened → the blank tab is closed and the usual error toast shows → Task 2 test.
- Patient without e-mail → `to` param absent, mail still opens → Task 1 test.
- Accents/apostrophes/`&` in names → encoded by `URLSearchParams` → Task 1 test with `Zoé & Léa`.
- Adult with a single height → no Taille pill; child weights → no IMC pill → Task 4 tests.

---

### Task 1: Gmail compose URL

**Files:**
- Create: `apps/frontend/src/lib/invoice-mail.ts`
- Test: `apps/frontend/src/lib/invoice-mail.test.ts`

**Interfaces:**
- Produces: `invoiceMailUrl(input: { invoice: Pick<InvoiceDto, 'type' | 'number' | 'serviceDate'>; patient: { firstName: string; email: string | null }; me: { firstName: string; lastName: string; email: string } }): string`

- [ ] **Step 1: Write the failing tests** — parse the result with `new URL(...)`:
  - origin+path `https://mail.google.com/mail/`; params `view=cm`, `fs=1`, `authuser=<me.email>`, `to=martine.roux@example.com`, `su=Facture n° 2026-0042`;
  - `body` equals the Global Constraints copy for `serviceDate: '2026-12-12T…'` → `… votre séance du 12 décembre 2026.` (use `formatLongDate` output, whatever its exact format, by computing the expectation with it);
  - credit note (`type: 'CREDIT_NOTE'`, number `A-2026-0001`): `su=Avoir n° A-2026-0001`, body contains `l’avoir de votre séance`;
  - `email: null` → `url.searchParams.has('to') === false`;
  - patient first name `Zoé & Léa` round-trips through `searchParams.get('body')`.
- [ ] **Step 2: Run** `npx vitest run src/lib/invoice-mail.test.ts` in `apps/frontend` → FAIL (module not found).
- [ ] **Step 3: Implement** with `URLSearchParams`; `isCreditNote` from `lib/invoices`, `formatLongDate` from `lib/utils`.
- [ ] **Step 4: Run** same command → PASS.
- [ ] **Step 5: Commit** `feat(invoices): gmail compose url for an invoice [skip ci]`

### Task 2: « Envoyer par mail » button

**Files:**
- Create: `apps/frontend/src/components/invoices/SendInvoiceButton.tsx`
- Modify: `components/invoices/InvoicesTable.tsx` (row actions, icon variant), `components/invoices/SessionInvoice.tsx` (`IssuedInvoice`, labelled variant), `components/consultations/SessionEndDialog.tsx` (labelled, next to « Télécharger la facture »)
- Test: `apps/frontend/src/components/invoices/SessionInvoice.test.tsx`

**Interfaces:**
- Consumes: `invoiceMailUrl` (Task 1), `downloadInvoicePdf`, `useMe()`, `GET /patients/:id` via `queryClient.fetchQuery({ queryKey: ['patient', id], … })` (same key as `usePatient`).
- Produces: `SendInvoiceButton({ invoice, showLabel = false }: { invoice: InvoiceDto; showLabel?: boolean })`. Icon `Mail`; label `Envoyer par mail`; icon-only aria-label `Envoyer ${invoiceFilename(invoice)} par mail`. Renders nothing when `invoice.recipient === 'PAYER'` or `!invoice.patientId`.

- [ ] **Step 1: Write failing tests** in `SessionInvoice.test.tsx` (mock `window.open` returning `{ location: { href: '' }, opener: {}, close: vi.fn() }`; mock `/patients/${PATIENT_ID}` and `/me` in `apiGet`; mock `downloadInvoicePdf` / `saveFile` as the file's existing download tests do):
  - `sends the invoice by mail`: click « Envoyer par mail » → `window.open` called with `('', '_blank')` synchronously (assert before awaiting); then `tab.location.href` starts with `https://mail.google.com/mail/` and contains the patient's encoded e-mail; PDF downloaded; toast text from Global Constraints shown.
  - `closes the tab when the PDF fails`: PDF route rejects → `tab.close` called, toast `Le PDF n’a pas pu être préparé. Réessayez.`
- [ ] **Step 2: Run** `npx vitest run src/components/invoices/SessionInvoice.test.tsx` → FAIL.
- [ ] **Step 3: Implement**: in the handler, `const tab = window.open('', '_blank')` first; then `await Promise.all([fetch patient, downloadInvoicePdf(invoice.id)])`; `tab.opener = null; tab.location.href = invoiceMailUrl(...)`; on error `tab?.close()` + toast. Disable while pending. Wire the three places.
- [ ] **Step 4: Run** the file, then the whole frontend suite `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(invoices): send a patient invoice by mail from gmail [skip ci]`

### Task 3: Child BMI chart title

**Files:**
- Modify: `apps/api/src/common/layout/patient-layout.ts:79`, `packages/types/src/index.ts:1258` (title), `apps/frontend/src/components/patient-file/MeasuresPanel.tsx` (title, description, doc comment), `apps/api/src/modules/patient-file/patient-file.controller.ts:156` (summary wording), `docs/PLAN.md:43` (« de corpulence » → « l’IMC de l’enfant selon l’âge »)
- Test: `MeasuresPanel.test.tsx` (`'Courbe de corpulence'` → new title), `CustomizableGrid.test.tsx:178` (move button label)

- [ ] **Step 1: Update the tests' expected titles** to `IMC de l’enfant selon l’âge`.
- [ ] **Step 2: Run** `npx vitest run src/components/patient-file/MeasuresPanel.test.tsx src/components/shared/CustomizableGrid.test.tsx` → FAIL.
- [ ] **Step 3: Change the titles** listed under Files (the description per Global Constraints).
- [ ] **Step 4: Run** those tests → PASS; `npm test` in `apps/api` for the layout specs → PASS.
- [ ] **Step 5: Commit** `fix(mesures): name the child BMI chart plainly [skip ci]`

### Task 4: Poids · IMC · Taille on the recap chart

**Files:**
- Modify: `apps/frontend/src/lib/measure-timeline.ts`, `apps/frontend/src/components/patient-file/MetricsChart.tsx`, `apps/frontend/src/components/patient-file/PatientRecap.tsx` (`KeyFigures`)
- Test: `apps/frontend/src/lib/measure-timeline.test.ts` (create if absent), `apps/frontend/src/components/patient-file/PatientRecap.test.tsx`

**Interfaces:**
- Produces in `measure-timeline.ts`: `type ChartSeries = MetricType | 'BMI'`; `type ChartPoint = { type: ChartSeries; value: number; measuredAt: string }`; `bmiSeries(measurements: TimelineMeasurement[]): ChartPoint[]` (one point per weight with `figures?.bmi && !figures.minor`, value `figures.bmi.value`).
- `MetricsChart` props become `measurements: ChartPoint[]`, `types: ChartSeries[]`; label/unit from `SERIES = { ...METRICS, BMI: { label: 'IMC', unit: '' } }`; tooltip/sr-only text without a trailing space when unit is empty. Existing callers (Measurement[] is assignable) unchanged.

- [ ] **Step 1: Write failing tests**
  - `bmiSeries`: from `measureTimeline` fixture → one point per weight with its `figures.bmi.value`; a weight with `figures.minor: true` → excluded; height rows → excluded.
  - `PatientRecap`: group `Mesure affichée` has buttons `Poids` and `IMC`, no `Taille` (fixture has one height); clicking `IMC` → chart `img` named `Courbe : IMC`. With a timeline where all weights have `minor: true` and two different heights → buttons `Poids`, `Taille`, no `IMC`.
- [ ] **Step 2: Run** `npx vitest run src/lib/measure-timeline.test.ts src/components/patient-file/PatientRecap.test.tsx` → FAIL.
- [ ] **Step 3: Implement**: `KeyFigures` switches `useMeasurements` → `useMeasureTimeline` (`timeline.measurements`, `timeline.lifeEvents` replace `useLifeEvents`); passes `measurements={[...timeline.measurements, ...bmiSeries(timeline.measurements)]}` and `types={['WEIGHT', 'BMI', ...(heightChanges(timeline.measurements) ? ['HEIGHT'] : [])]}`. `MetricsChart` already hides pills for series without data.
- [ ] **Step 4: Run** those tests, then `npm test`, `npm run lint` and `npx tsc --noEmit` in `apps/frontend` → PASS.
- [ ] **Step 5: Commit** `feat(recap): bmi and height curves on the key figures chart` (last commit: no `[skip ci]`)
