import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { PatientExportDto } from '@vp/types';
import { Children, type ReactNode } from 'react';

import { formatAmount } from '../../lib/invoice-document';
import {
  EVENT_CATEGORIES,
  FILE_FIELD_TYPES,
  FILE_FIELDS,
  type LifeEventCategory,
  METRICS,
  type MetricType,
  PAYMENT_METHODS,
} from '../../lib/patient-file';
import { statusLabel } from '../shared/StatusBadge';

const styles = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 56, paddingHorizontal: 40, fontSize: 10, fontFamily: 'Helvetica', color: '#1a1a1a' },
  header: { marginBottom: 20 },
  title: { fontSize: 18, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  subtitle: { fontSize: 9, color: '#666', marginBottom: 2 },
  section: { marginBottom: 16 },
  sectionTitle: {
    fontSize: 12,
    fontFamily: 'Helvetica-Bold',
    marginBottom: 8,
    color: '#333',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e5e5',
    paddingBottom: 4,
  },
  heading: { fontSize: 10, fontFamily: 'Helvetica-Bold', marginTop: 8, marginBottom: 3 },
  row: { flexDirection: 'row', marginBottom: 3 },
  label: { width: 140, color: '#666', fontSize: 9 },
  value: { flex: 1, lineHeight: 1.4 },
  text: { lineHeight: 1.4 },
  note: { color: '#999', fontSize: 9, marginTop: 4 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#f5f5f5', paddingVertical: 4, paddingHorizontal: 6, marginBottom: 2 },
  tableRow: { flexDirection: 'row', paddingVertical: 3, paddingHorizontal: 6, borderBottomWidth: 0.5, borderBottomColor: '#e5e5e5' },
  cell: { flex: 1, fontSize: 9, paddingRight: 4 },
  headerCell: { flex: 1, fontSize: 9, fontFamily: 'Helvetica-Bold', paddingRight: 4 },
  footer: { position: 'absolute', bottom: 24, left: 40, right: 40, fontSize: 8, color: '#999', textAlign: 'center' },
});

const CONSENTS: Record<string, string> = {
  data_processing: 'Traitement des données',
  health_data: 'Données de santé',
  communication: 'Communications',
};

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
/** A day stored at midnight UTC (dates without a time) */
const day = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : null);
/** A moment, in the practitioner's time zone */
const moment = (iso: string) => dateTimeFormat.format(new Date(iso)).replace(' ', ' à ');
const money = (cents: number | null) => (cents === null ? null : formatAmount(cents));

/**
 * The whole file of a patient (her right of access): every record the app stores about her,
 * each section said empty rather than left out.
 */
export function PatientPdfDocument({ data }: { data: PatientExportDto }) {
  const practitioner = data.practitioner.practice?.practiceName || `${data.practitioner.firstName} ${data.practitioner.lastName}`;
  const fileFields = FILE_FIELD_TYPES.map((field) => ({ field, entries: data.fileEntries.filter((e) => e.field === field) })).filter(
    (f) => f.entries.length > 0,
  );

  return (
    <Document title={`Dossier de ${data.firstName} ${data.lastName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>
            Dossier de {data.firstName} {data.lastName}
          </Text>
          <Text style={styles.subtitle}>Toutes les données enregistrées par {practitioner}</Text>
          <Text style={styles.subtitle}>Édité le {moment(new Date().toISOString())}</Text>
        </View>

        <Section title="Identité et coordonnées">
          <Info label="Sexe" value={data.sex === 'F' ? 'Femme' : data.sex === 'M' ? 'Homme' : null} />
          <Info
            label="Date de naissance"
            value={data.dateOfBirth && `${day(data.dateOfBirth)}${data.birthDateEstimated ? ' (estimée d’après l’âge)' : ''}`}
          />
          <Info label="E-mail" value={data.email} />
          <Info label="Téléphone" value={data.phone} />
          <Info label="Adresse" value={[data.address, [data.zipCode, data.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')} />
          <Info label="Situation familiale" value={data.familySituation} />
          <Info label="Profession" value={data.profession} />
          <Info label="Médecin traitant" value={data.gpName} />
          <Info label="Adressé(e) par" value={data.referralSource} />
          <Info label="Motif de consultation" value={data.consultationReason} />
          <Info label="Dossier créé le" value={day(data.createdAt)} />
          <Info label="Dernière modification" value={day(data.updatedAt)} />
          {data.archivedAt && <Info label="Archivé le" value={day(data.archivedAt)} />}
        </Section>

        <Section title="Consentements">
          {data.consents.flatMap((c, i) => [
            <Info
              key={`c${i}`}
              label={CONSENTS[c.type] ?? c.type}
              value={`Donné le ${day(c.givenAt)} (version ${c.version})${c.revokedAt ? `, retiré le ${day(c.revokedAt)}` : ''}`}
            />,
            c.evidence && <Info key={`e${i}`} label="Preuve" value={c.evidence} />,
          ])}
        </Section>

        <Section title="Dossier médical">
          {fileFields.flatMap(({ field, entries }) =>
            headed(
              field,
              FILE_FIELDS[field],
              entries.map((e, i) => <Info key={i} label={day(e.date)!} value={e.content} />),
            ),
          )}
        </Section>

        <Section title="Mesures">
          {table(
            ['Date', 'Mesure', 'Valeur', 'Note'],
            data.measurements.map((m) => {
              const metric = METRICS[m.type as MetricType];
              return [day(m.measuredAt), metric?.label ?? m.type, `${m.value.toLocaleString('fr-FR')} ${metric?.unit ?? ''}`, m.note];
            }),
          )}
        </Section>

        <Section title="Événements de vie">
          {table(
            ['Date', 'Catégorie', 'Événement'],
            data.lifeEvents.map((e) => [day(e.date), e.category ? EVENT_CATEGORIES[e.category as LifeEventCategory] : null, e.title]),
          )}
        </Section>

        <Section title="Rendez-vous">
          {table(
            ['Date', 'Type', 'Durée', 'Statut', 'Motif'],
            data.appointments.map((a) => [
              moment(a.startAt),
              statusLabel(a.type),
              `${a.duration} min`,
              statusLabel(a.status),
              [a.reason, a.cancelReason && `Annulation : ${a.cancelReason}`].filter(Boolean).join(' — '),
            ]),
          )}
        </Section>

        <Section title="Séances">
          {data.consultations.flatMap((s, i) =>
            headed(`s${i}`, `${day(s.date)}${s.formulaLabel ? ` — ${s.formulaLabel}` : ''}`, [
              <Info key="h" label="Habitudes et évolution" value={s.habits} />,
              <Info key="w" label="Travail en consultation" value={s.sessionWork} />,
              <Info key="a" label="Conseils" value={s.advice} />,
              <Info key="p" label="Tarif" value={money(s.priceCents)} />,
              !!s.discountCents && (
                <Info key="d" label="Remise" value={`${money(s.discountCents)}${s.discountReason ? ` (${s.discountReason})` : ''}`} />
              ),
              !!s.payerCents && <Info key="c" label="Pris en charge" value={`${money(s.payerCents)} par ${s.payer?.name ?? 'un organisme'}`} />,
              s.patientCents !== null && <Info key="r" label="À la charge du patient" value={money(s.patientCents)} />,
              <Info key="m" label="Règlement" value={PAYMENT_METHODS[s.paymentMethod]} />,
              ...s.invoiceLines.map((l, j) => (
                <Info
                  key={`l${j}`}
                  label="Facturée à l’organisme"
                  value={`Facture n° ${l.invoice.number} du ${day(l.invoice.issuedAt)} : ${formatAmount(l.amountCents, l.invoice.currency)}`}
                />
              )),
            ]),
          )}
        </Section>

        <Section title="Comptes rendus au médecin">
          {data.gpReports.flatMap((r, i) =>
            headed(`r${i}`, `${day(r.date)} — ${r.status === 'SENT' ? `envoyé le ${day(r.sentAt)}` : 'brouillon'}`, [
              <Text key="t" style={styles.text}>
                {r.content}
              </Text>,
            ]),
          )}
        </Section>

        <Section title="Prises en charge">
          {table(
            ['Organisme', 'Part', 'Séances', 'Période', 'N° de prise en charge'],
            data.coverages.map((c) => [
              c.payer.name,
              c.kind === 'PERCENT' ? `${c.value} %` : `${money(c.value)} par séance`,
              c.maxSessions ? `${c.maxSessions} au plus` : null,
              [c.startDate && `du ${day(c.startDate)}`, c.endDate && `au ${day(c.endDate)}`].filter(Boolean).join(' '),
              c.coverageNumber,
            ]),
          )}
        </Section>

        <Section title="Factures et avoirs">
          {table(
            ['N°', 'Émise le', 'Prestation', 'Montant', 'Règlement'],
            data.invoices.map((inv) => [
              `${inv.type === 'CREDIT_NOTE' ? 'Avoir ' : ''}${inv.number}`,
              day(inv.issuedAt),
              `${inv.serviceLabel} du ${day(inv.serviceDate)}`,
              formatAmount(inv.amountCents, inv.currency),
              inv.cancelledAt ? `Annulée le ${day(inv.cancelledAt)}` : PAYMENT_METHODS[inv.paymentMethod],
            ]),
          )}
        </Section>

        <Section title="Documents">
          {table(
            ['Ajouté le', 'Nom', 'Type', 'Description'],
            data.documents.map((d) => [day(d.createdAt), d.name, statusLabel(d.type), d.description]),
          )}
          {data.documents.length > 0 && (
            <Text style={styles.note}>Les fichiers eux-mêmes se téléchargent un par un depuis l’onglet Documents du dossier.</Text>
          )}
        </Section>

        <Section title="Tâches">
          {table(
            ['Créée le', 'Tâche', 'Statut', 'Échéance'],
            data.tasks.map((t) => [day(t.createdAt), [t.title, t.description].filter(Boolean).join(' — '), statusLabel(t.status), day(t.dueAt)]),
          )}
        </Section>

        <Text style={styles.footer} fixed render={({ pageNumber, totalPages }) => `Document confidentiel — page ${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>
  );
}

/**
 * A section, « Aucune donnée. » when it has nothing. Its title never ends a page alone: it is
 * kept with the first block (a table header and its first row, a sub-heading and its first line).
 */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const [first, ...rest] = Children.toArray(children);
  return (
    <View style={styles.section}>
      <View wrap={false}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {first ?? <Text style={styles.note}>Aucune donnée.</Text>}
      </View>
      {rest}
    </View>
  );
}

/** A sub-heading and its lines, the heading kept with the first line. */
function headed(key: string, heading: string, lines: ReactNode[]): ReactNode[] {
  const [first, ...rest] = Children.toArray(lines);
  return [
    <View key={key} wrap={false}>
      <Text style={styles.heading}>{heading}</Text>
      {first}
    </View>,
    ...rest,
  ];
}

/** A table as blocks: its header with the first row, then one block per row (nothing when empty). */
function table(head: string[], rows: (string | null | undefined)[][]): ReactNode[] {
  const line = (cells: (string | null | undefined)[], i: number) => (
    <View key={i} style={styles.tableRow} wrap={false}>
      {cells.map((cell, j) => (
        <Text key={j} style={styles.cell}>
          {cell || '—'}
        </Text>
      ))}
    </View>
  );
  if (rows.length === 0) return [];
  return [
    <View key="head" wrap={false}>
      <View style={styles.tableHeader}>
        {head.map((h) => (
          <Text key={h} style={styles.headerCell}>
            {h}
          </Text>
        ))}
      </View>
      {line(rows[0], 0)}
    </View>,
    ...rows.slice(1).map((row, i) => line(row, i + 1)),
  ];
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value || '—'}</Text>
    </View>
  );
}
