// ─── Enums ───────────────────────────────────────────────────────────────────

export enum UserRole {
  ADMIN = 'ADMIN',
  PRATICIENNE = 'PRATICIENNE',
  ASSISTANTE = 'ASSISTANTE',
}

export enum Sex {
  F = 'F',
  M = 'M',
}

export enum AppointmentStatus {
  SCHEDULED = 'SCHEDULED',
  CONFIRMED = 'CONFIRMED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
}

export enum AppointmentType {
  IN_PERSON = 'IN_PERSON',
  VIDEO = 'VIDEO',
  PHONE = 'PHONE',
}

/** How a session was paid. NONE = « Non réglé ». */
export enum PaymentMethod {
  CASH = 'CASH',
  CHECK = 'CHECK',
  CARD = 'CARD',
  TRANSFER = 'TRANSFER',
  NONE = 'NONE',
}

/** Sections of the medical file, in the practitioner's order. */
export enum FileField {
  HEALTH = 'HEALTH',
  FAMILY_HISTORY = 'FAMILY_HISTORY',
  PSYCHOLOGY = 'PSYCHOLOGY',
  PHYSICAL_ACTIVITY = 'PHYSICAL_ACTIVITY',
  WEIGHT_HISTORY = 'WEIGHT_HISTORY',
  ALLERGIES = 'ALLERGIES',
  BLOOD_GLUCOSE = 'BLOOD_GLUCOSE',
  CHOLESTEROL_TRIGLYCERIDES = 'CHOLESTEROL_TRIGLYCERIDES',
  AVERSIONS = 'AVERSIONS',
  TASTES = 'TASTES',
}

export enum GpReportStatus {
  DRAFT = 'DRAFT',
  SENT = 'SENT',
}

export enum TaskStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  DONE = 'DONE',
  CANCELLED = 'CANCELLED',
}

export enum TaskPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum DocumentType {
  ANALYSIS = 'ANALYSIS',
  PRESCRIPTION = 'PRESCRIPTION',
  REPORT = 'REPORT',
  CONSENT = 'CONSENT',
  OTHER = 'OTHER',
}

export enum AuditAction {
  CREATE = 'CREATE',
  READ = 'READ',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
  LOGIN = 'LOGIN',
  LOGOUT = 'LOGOUT',
  EXPORT = 'EXPORT',
}

// ─── User ─────────────────────────────────────────────────────────────────────

export interface UserDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  isActive: boolean;
  /** Users list (admin): when her authenticator app was confirmed; null = to do at next sign-in */
  twoFactorEnabledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** No password: the person signs in with the Google account of this address. */
export interface CreateUserDto {
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
}

export interface UpdateUserDto {
  firstName?: string;
  lastName?: string;
  email?: string;
  role?: UserRole;
  isActive?: boolean;
}

// ─── Settings (the signed-in user) ─────────────────────────────────────────────

/** Appearance: LIGHT, DARK, or SYSTEM (follows the device). */
export type Theme = 'LIGHT' | 'DARK' | 'SYSTEM';

/** EUR (France) or CHF (Switzerland), from the practitioner's country */
export type Currency = 'EUR' | 'CHF';

/** Where the practitioner works: her identifiers and her currency */
export type Country = 'FR' | 'CH';

/** GET /me */
export interface MeDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: UserRole;
  theme: Theme;
  /** When her authenticator app was confirmed (two-step verification, mandatory) */
  twoFactorEnabledAt: string | null;
  /** Unused recovery codes */
  recoveryCodesLeft: number;
  /** Her currency (EUR for an admin or a practitioner who has not filled in her activity) */
  currency: Currency;
  /** Her display preferences: the sort of each table (see UiPreferences) */
  ui: UiPreferences;
}

// ─── Google Calendar (lot 17) ───────────────────────────────────────────────────

/** Where an appointment stands with the practitioner's Google Calendar */
export type CalendarSyncStatus = 'NONE' | 'PENDING' | 'SYNCED' | 'FAILED';

/** GET /me/google-calendar (and the answer of every change to it) */
/** Settings › Envoi des factures par Gmail: her invoices leave from her own Gmail. */
export interface GoogleMailStatusDto {
  /** On with the Google Calendar sync of this deployment: otherwise the section is hidden */
  enabled: boolean;
  connected: boolean;
  /** The sender */
  googleEmail: string | null;
  /** She withdrew the access in her Google account: to connect again */
  revoked: boolean;
}

export interface GoogleCalendarStatusDto {
  /** The sync is on for this deployment: otherwise the section is hidden */
  enabled: boolean;
  connected: boolean;
  googleEmail: string | null;
  /** « Inviter le patient » ticked by default on a new appointment */
  inviteByDefault: boolean;
  /** She withdrew the access in her Google account: to connect again */
  revoked: boolean;
  /**
   * Colour of her appointments in Google Calendar: a Google event colour id ("1".."11"), null for
   * her calendar's own. They always go to her main calendar.
   */
  colorId: string | null;
  /** Her appointments not in her calendar yet (Google did not answer): she sends them again */
  pendingCount: number;
}

/** POST /me/google-calendar/sync */
export interface GoogleCalendarSyncResult {
  sent: number;
  /** Not sent yet (Google did not answer, or no time left): for her next click */
  pending: number;
}

/** POST /appointments/:id/calendar-sync */
export interface CalendarResendResult {
  id: string;
  calendarSyncStatus: CalendarSyncStatus;
}

/** POST /auth/google: Google is done, the code of her authenticator app is still to type. */
export interface TwoFactorChallengeDto {
  twoFactor: 'setup' | 'verify';
  challengeToken: string;
  /** First sign-in (or after a reset): the secret to add to her app */
  setup?: { secret: string; otpauthUrl: string };
}

/** PATCH /me */
export interface UpdateMeDto {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  theme?: Theme;
}

/** GET/PATCH /me/activity: who she is, printed on the invoices. Empty fields are null. */
export interface ActivityDto {
  /** Name printed on the invoices */
  practiceName: string | null;
  country: Country;
  /** 14 digits */
  siret: string | null;
  /** 9 digits */
  adeli: string | null;
  /** 11 digits */
  rpps: string | null;
  /** CH: 13 digits */
  gln: string | null;
  /** CH: « H123456 » */
  rcc: string | null;
  vatMention: string | null;
  invoiceFooter: string | null;
  /** Her signature (PNG data URL), printed on the invoices; changed with PUT/DELETE /me/activity/signature */
  signature: string | null;
}

/** GET /me/practices: where she consults, active ones first (default one first), then archived. */
export interface PracticeDto {
  id: string;
  name: string;
  address: string | null;
  zipCode: string | null;
  city: string | null;
  phone: string | null;
  /** Only when it differs from the activity's */
  siret: string | null;
  /** Exactly one active practice is the default one */
  isDefault: boolean;
  archivedAt: string | null;
}

export interface CreatePracticeDto {
  name: string;
  address?: string | null;
  zipCode?: string | null;
  city?: string | null;
  phone?: string | null;
  siret?: string | null;
}

export interface UpdatePracticeDto extends Partial<CreatePracticeDto> {
  /** true: becomes the default one (the previous default stops being it) */
  isDefault?: true;
  /** true: archived (not the last active one); false: offered again */
  archived?: boolean;
}

/** GET /me/formulas: offered ones first (in her order), then archived ones. */
export interface FormulaDto {
  firstAppointment: boolean;
  id: string;
  label: string;
  /** Null: price still to fill in */
  priceCents: number | null;
  /** Duration of an appointment of this type */
  durationMinutes: number;
  position: number;
  /** Set: no longer offered for new sessions */
  archivedAt: string | null;
}

export interface CreateFormulaDto {
  firstAppointment?: boolean;
  label: string;
  priceCents?: number | null;
  durationMinutes?: number;
}

export interface UpdateFormulaDto {
  firstAppointment?: boolean;
  label?: string;
  priceCents?: number | null;
  durationMinutes?: number;
  /** false: offer an archived formula again */
  archived?: boolean;
}

/** DELETE /me/formulas/:id: a formula used by sessions is archived instead of deleted. */
export interface RemoveFormulaResult {
  deleted: boolean;
  formula: FormulaDto | null;
}

// ─── Patient ──────────────────────────────────────────────────────────────────

/** Adult BMI categories (18 and over) */
export type BmiCategory = 'UNDERWEIGHT' | 'NORMAL' | 'OVERWEIGHT' | 'OBESITY' | 'MASSIVE_OBESITY';

/** Under 18: where the BMI falls among the IOTF curves (grade 3 is the most severe thinness) */
export type IotfClass = 'THINNESS_3' | 'THINNESS_2' | 'THINNESS_1' | 'NORMAL' | 'OVERWEIGHT' | 'OBESITY';

/** The IOTF cut-offs at one age, named by the adult BMI each curve reaches at 18 */
export interface IotfCutoffsDto {
  thinness3: number;
  thinness2: number;
  thinness1: number;
  overweight: number;
  obesity: number;
}

export interface BmiDto {
  value: number;
  /** Adult category; null under 18, where `child` applies instead */
  category: BmiCategory | null;
  child: {
    /** Exact age at the measurement, in years */
    ageYears: number;
    /** Null before 2 years or when the sex is not known */
    class: IotfClass | null;
    cutoffs: IotfCutoffsDto | null;
  } | null;
}

/** Basal metabolic rate per day */
export interface BmrDto {
  mj: number;
  kcal: number;
  /** Under 18: the Black formula is an adult one, shown with « formule adulte » */
  adultFormulaForMinor: boolean;
}

export interface PatientDto {
  id: string;
  firstName: string;
  lastName: string;
  sex: Sex | null;
  dateOfBirth: string | null;
  /** Only the age was known: dateOfBirth is January 1st of the estimated birth year */
  birthDateEstimated: boolean;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  familySituation: string | null;
  profession: string | null;
  /** Médecin traitant */
  gpName: string | null;
  /** Motif (practitioner only) */
  consultationReason?: string | null;
  /** Adressé par */
  referralSource: string | null;
  archivedAt: string | null;
  practitionerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PatientListItemDto extends PatientDto {
  lastAppointmentAt: string | null;
  /** Latest BMI (practitioner only) */
  bmi?: BmiDto | null;
}

export interface CreatePatientDto {
  firstName: string;
  lastName: string;
  sex?: Sex | null;
  dateOfBirth?: string | null;
  /** Declared age, when the birth date is unknown (exclusive with dateOfBirth) */
  age?: number;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  zipCode?: string;
  familySituation?: string;
  profession?: string;
  gpName?: string;
  referralSource?: string;
  consultationReason?: string;
}

export type UpdatePatientDto = Partial<CreatePatientDto>;

// ─── Patient file ─────────────────────────────────────────────────────────────

/** What is needed for a figure and not known yet */
export type MissingData = 'weight' | 'height' | 'sex' | 'age';

/** Computed for each session, never stored (docs/REFONTE.md § 3.1). */
export interface SessionFiguresDto {
  /** Age on the session's date */
  age: number | null;
  /** Under 18 on that date */
  minor: boolean;
  weight: number | null;
  /** The height known on that date (§ 3.1), with its date */
  height: { value: number; measuredAt: string } | null;
  bmi: BmiDto | null;
  bmr: BmrDto | null;
  missing: MissingData[];
}

/** A session ("séance"): one row of the practitioner's follow-up sheet. */
export interface ConsultationDto {
  payerOverrideCents?: number | null;
  id: string;
  patientId: string;
  practitionerId: string;
  appointmentId: string | null;
  date: string;
  formulaId: string | null;
  /** Copied from the formula at the time of the session */
  formulaLabel: string | null;
  priceCents: number | null;
  paymentMethod: PaymentMethod;
  /** Where it took place: its address goes on the invoice */
  practiceId: string | null;
  practice?: { id: string; name: string } | null;
  /** Discount (« remise »): cents (AMOUNT) or percent (PERCENT); null: none */
  discountKind: ShareKind | null;
  discountValue: number | null;
  discountReason: string | null;
  /** The split of the price, computed then kept (lot 16). Null without a price. */
  discountCents: number | null;
  /** price − discount = payer part + patient part */
  netCents: number | null;
  payerCents: number | null;
  patientCents: number | null;
  /** The payer of the payer part */
  payerId: string | null;
  payer?: { id: string; name: string } | null;
  /** The coverage considered (kept even when it no longer applied: sessions or period over) */
  coverageId: string | null;
  coverage?: {
    id: string;
    maxSessions: number | null;
    startDate: string | null;
    endDate: string | null;
    payer: { id?: string; name: string };
  } | null;
  /** Habitudes et évolution */
  habits: string | null;
  /** Travail en consultation */
  sessionWork: string | null;
  /** Conseils diététiques */
  advice: string | null;
  createdAt: string;
  updatedAt: string;
  /** 0 for the « Bilan », then 1, 2… (« Suivi 1 », « Suivi 2 »…) */
  sequence: number;
  figures: SessionFiguresDto;
  weightChange: { sincePrevious: number | null; sinceFirst: number | null };
  /** Advice given at the previous session */
  previousAdvice: string | null;
  /**
   * Opened session only: the patient's last weight and height known on its day, from another
   * session or taken on their own (offered on its empty fields, never saved without her)
   */
  lastKnown?: Partial<Record<'WEIGHT' | 'HEIGHT', { value: number; measuredAt: string }>>;
  /** After moving the session to another day: an issued invoice keeps the date of the service */
  invoiceKeepsDate?: boolean;
}

export interface UpdateConsultationDto {
  expectedPayerId?: string;
  payerOverrideCents?: number | null;
  date?: string;
  formulaId?: string | null;
  paymentMethod?: PaymentMethod;
  practiceId?: string;
  /** null removes the discount (its value and reason with it) */
  discountKind?: ShareKind | null;
  discountValue?: number | null;
  discountReason?: string | null;
  habits?: string;
  sessionWork?: string;
  advice?: string;
}

/** One version of a section of the medical file. */
export interface FileEntryDto {
  id: string;
  patientId: string;
  consultationId: string | null;
  field: FileField;
  content: string;
  /** Day of this version */
  date: string;
  createdAt: string;
  updatedAt: string;
}

/** A section of the medical file: its current value and how many versions it has. */
export interface FileSectionDto {
  field: FileField;
  current: Pick<FileEntryDto, 'id' | 'field' | 'content' | 'date' | 'updatedAt' | 'consultationId'> | null;
  versionCount: number;
}

/** A report to the patient's general practitioner. */
export interface GpReportDto {
  id: string;
  patientId: string;
  authorId: string;
  date: string;
  content: string;
  status: GpReportStatus;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A report as it will be printed: with her letterhead (« Mon activité » and her default practice). */
export interface GpReportDocumentDto extends GpReportDto {
  patient: { firstName: string; lastName: string; gpName: string | null };
  /** Name of the practice first, then address, phone, e-mail, ADELI or RPPS */
  letterhead: string[];
}

// ─── Appointment ─────────────────────────────────────────────────────────────

export interface AppointmentDto {
  id: string;
  patientId: string;
  patient: Pick<PatientDto, 'id' | 'firstName' | 'lastName'>;
  practitionerId: string;
  startAt: string;
  endAt: string;
  duration: number;
  type: AppointmentType;
  status: AppointmentStatus;
  /** Type of appointment (one of her formulas) */
  formulaId: string | null;
  formula: { id: string; label: string } | null;
  /** Where it takes place; null for a video or phone appointment */
  practiceId: string | null;
  practice: { id: string; name: string } | null;
  /** Optional note */
  reason: string | null;
  consultation?: { id: string } | null;
  /** Google Calendar (lot 17): the patient gets Google's invitation */
  invitePatient: boolean;
  calendarSyncStatus: CalendarSyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppointmentDto {
  patientId: string;
  startAt: string;
  /** Minutes; defaults to the duration of the formula */
  duration?: number;
  type: AppointmentType;
  formulaId?: string | null;
  /** In person: defaults to her default practice. Ignored for video and phone. */
  practiceId?: string | null;
  reason?: string | null;
  /** Google Calendar: the patient gets the invitation (needs his e-mail) */
  invitePatient?: boolean;
}

/** GET /appointments/options?patientId=: what an appointment of that patient can be booked with. */
export interface BookingOptionsDto {
  suggestedFormulaId?: string | null;
  /** Her offered formulas, in her order */
  formulas: Pick<FormulaDto, 'id' | 'label' | 'priceCents' | 'durationMinutes'>[];
  /** Her active practices, the default one first */
  practices: Pick<PracticeDto, 'id' | 'name' | 'address' | 'zipCode' | 'city' | 'isDefault'>[];
  /**
   * With a patient: set when the appointment goes to the practitioner's Google Calendar, to offer
   * the invitation (null otherwise)
   */
  calendar?: { inviteByDefault: boolean; patientEmail: string | null } | null;
}

export interface UpdateAppointmentDto extends Partial<CreateAppointmentDto> {
  status?: AppointmentStatus;
}

// ─── Document ─────────────────────────────────────────────────────────────────

// ─── Task ─────────────────────────────────────────────────────────────────────

export interface TaskDto {
  id: string;
  title: string;
  description: string | null;
  patientId: string | null;
  patient: Pick<PatientDto, 'id' | 'firstName' | 'lastName'> | null;
  appointmentId: string | null;
  assignedToId: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaskDto {
  title: string;
  description?: string;
  patientId?: string;
  appointmentId?: string;
  priority?: TaskPriority;
  dueAt?: string;
}

// ─── Audit ────────────────────────────────────────────────────────────────────

// ─── Charts ───────────────────────────────────────────────────────────────────

/** Steps of a time axis (Paris time). They are not dimension keys: `x=day` is a time axis. */
export const CHART_TIME_BUCKETS = ['hour', 'day', 'week', 'month'] as const;
export type ChartTimeBucket = (typeof CHART_TIME_BUCKETS)[number];

/**
 * Relative periods, kept as such in a chart so that it stays current; any other period is written
 * « 2026-11-01..2026-11-30 ». The API keeps a copy (it cannot import this package at run time);
 * a test checks both agree.
 */
export const CHART_RANGE_PRESETS = {
  month: 'Mois en cours',
  'last-month': 'Mois dernier',
  '7d': '7 derniers jours',
  '30d': '30 derniers jours',
  '90d': '90 derniers jours',
  year: 'Depuis le 1er janvier',
} as const;
export type ChartRangePreset = keyof typeof CHART_RANGE_PRESETS;

const chartDay = (day: string, add: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + add)).toISOString().slice(0, 10);
};

/** The days (both included) of a preset or of « from..to », seen on `today` (a Paris day); null when unknown. */
export function resolveChartRange(range: string, today: string): { from: string; to: string } | null {
  const month = `${today.slice(0, 7)}-01`;
  switch (range) {
    case 'month':
      return { from: month, to: today };
    case 'last-month': {
      const to = chartDay(month, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
    case '7d':
    case '30d':
    case '90d':
      return { from: chartDay(today, 1 - parseInt(range, 10)), to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
  const [from, to, ...rest] = range.split('..');
  // A real calendar day only (« 2026-02-30 » is not one)
  const isDay = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && chartDay(d, 0) === d;
  return isDay(from) && isDay(to) && !rest.length ? { from, to } : null;
}

/** A measure or a dimension a chart can use, as GET /charts/sources/:source lists them. */
export interface ChartSourceInfo {
  label: string;
  metrics: { key: string; label: string }[];
  /** `filter`: the filter parameter a value can be added to (a click on a bar) */
  dimensions: { key: string; label: string; filter?: string }[];
}

/**
 * GET /charts/aggregate: ready to draw. `buckets` are the X values in order (time steps as keys:
 * « 2026-12-01 », « 2026-12-01T14 », a week's Monday, « 2026-12 »), empty ones included; `series`
 * the breakdown's values (none without one), each with a value per bucket. A key null: no value;
 * `other`: « Autres », the values past the first ones.
 */
export interface ChartData {
  range: { from: string; to: string };
  buckets: { key: string | null; label: string; other?: true; total: number }[];
  series: { key: string | null; label: string; other?: true; total: number; values: number[] }[];
  total: number;
}

/**
 * A chart saved on a dashboard: the parameters of GET /charts/aggregate (the filter is the page's)
 * and its title. The period stays relative (« 30d ») so that the tile stays current.
 */
export interface ChartTile {
  title: string;
  source: string;
  metric: string;
  /** A time step (CHART_TIME_BUCKETS) or a dimension */
  x: string;
  breakdown?: string;
  range: string;
}

const CHART_KEY = /^[a-zA-Z]{1,40}$/;
const CHART_RANGE = /^[a-z0-9.-]{2,30}$/;
export const MAX_TILE_TITLE = 80;

/** A saved tile of the right shape, or null; whether its source still knows it is checked when drawn. */
export function readChartTile(value: unknown): ChartTile | null {
  if (!value || typeof value !== 'object') return null;
  const { title, source, metric, x, breakdown, range } = value as Record<string, unknown>;
  const key = (v: unknown): v is string => typeof v === 'string' && CHART_KEY.test(v);
  if (typeof title !== 'string' || !title.trim() || title.length > MAX_TILE_TITLE) return null;
  if (!key(source) || !key(metric) || !key(x) || (breakdown !== undefined && !key(breakdown))) return null;
  if (typeof range !== 'string' || !CHART_RANGE.test(range)) return null;
  return { title: title.trim(), source, metric, x, ...(breakdown !== undefined && { breakdown }), range };
}

// ─── Common ───────────────────────────────────────────────────────────────────

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

/** An appointment as shown on the dashboard, with its session if one was started. */
export interface DashboardAppointmentDto extends AppointmentDto {
  consultation: { id: string } | null;
}

export interface DashboardSummary {
  /** Today's appointments, earliest first, with their session if it was started */
  todayAppointments: DashboardAppointmentDto[];
  /** Current patients with nothing booked and no session for 6 weeks */
  followUps: {
    patient: Pick<PatientDto, 'id' | 'firstName' | 'lastName' | 'phone' | 'email'>;
    /** Date of the last session, null if there never was one */
    lastSessionAt: string | null;
    daysSince: number | null;
  }[];
  tasks: TaskDto[];
}

// ─── Invoices ─────────────────────────────────────────────────────────────────

/** INVOICE: « facture » (2026-0001). CREDIT_NOTE: « avoir » (A-2026-0001), cancels an invoice. */
export enum InvoiceType {
  INVOICE = 'INVOICE',
  CREDIT_NOTE = 'CREDIT_NOTE',
}

/** Who an invoice is addressed to: the patient (one session) or a payer (a period). */
export type InvoiceRecipient = 'PATIENT' | 'PAYER';

/** One session of a payer invoice (or of its credit note, in negative): nothing medical. */
export interface InvoiceLineDto {
  id: string;
  invoiceId: string;
  consultationId: string | null;
  position: number;
  serviceDate: string;
  serviceLabel: string;
  patientFirstName: string;
  patientLastName: string;
  coverageNumber: string | null;
  amountCents: number;
}

/** Another document an invoice is linked to */
export interface InvoiceLinkDto {
  id: string;
  number: string;
  issuedAt: string;
}

/**
 * An invoice or a credit note. Never changed once issued: it keeps copies of the practice,
 * the patient and the session as they were then (patientId / consultationId become null
 * when those are deleted).
 */
export interface InvoiceDto {
  id: string;
  practitionerId: string;
  patientId: string | null;
  consultationId: string | null;
  type: InvoiceType;
  /** Patient invoices and payer invoices share one series of numbers */
  recipient: InvoiceRecipient;
  /** Payer invoices: the payer billed */
  payerId: string | null;
  year: number;
  sequence: number;
  /** "2026-0001" or "A-2026-0001" */
  number: string;
  issuedAt: string;
  /** Negative for a credit note. Patient invoices: the patient part. */
  amountCents: number;
  /** Payer invoices: NONE (their payment is followed with paidAt) */
  paymentMethod: PaymentMethod;
  /** Formula of the session */
  serviceLabel: string;
  /** Date of the session (payer invoices: end of the period) */
  serviceDate: string;
  /** Patient invoices (lot 16): price, discount, payer part. Null on invoices issued before. */
  priceCents: number | null;
  discountCents: number | null;
  discountReason: string | null;
  payerCents: number | null;
  /** Patient invoices: the payer of the payer part. Payer invoices: the payer billed. */
  payerName: string | null;
  /** Payer invoices: the payer as it was at issue, and the period (days, both included) */
  payerAddress: string | null;
  payerZipCode: string | null;
  payerCity: string | null;
  payerContact: string | null;
  conventionReference: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** Payer invoices: « réglée le … »; null: « en attente » */
  paidAt: string | null;
  practiceName: string;
  practiceAddress: string | null;
  practiceZipCode: string | null;
  practiceCity: string | null;
  practicePhone: string | null;
  siret: string | null;
  adeli: string | null;
  rpps: string | null;
  gln: string | null;
  rcc: string | null;
  /** EUR or CHF, from her country at issue */
  currency: Currency;
  vatMention: string | null;
  invoiceFooter: string | null;
  /** Her signature at issue (null: none, or issued before signatures) */
  signatureId: string | null;
  /** Null on payer invoices */
  patientFirstName: string | null;
  patientLastName: string | null;
  patientAddress: string | null;
  patientZipCode: string | null;
  patientCity: string | null;
  /** Invoices: set once cancelled by a credit note */
  cancelledAt: string | null;
  cancelReason: string | null;
  creditNoteId: string | null;
  replacedById: string | null;
  /** Patient invoices: last sent from her Gmail (null: never) */
  sentAt: string | null;
  createdAt: string;
  /** Invoices: the credit note that cancels it */
  creditNote: InvoiceLinkDto | null;
  /** Invoices: the invoice issued in its place */
  replacedBy: InvoiceLinkDto | null;
  /** Credit notes: the invoice it cancels */
  cancels: InvoiceLinkDto | null;
  /** The invoice this one replaces */
  replaces: InvoiceLinkDto | null;
  /** GET /invoices/:id/document of a payer invoice: its sessions */
  lines?: InvoiceLineDto[];
  /** GET /invoices/:id/document and /preview: the signature image (PNG data URL) */
  signatureImage?: string | null;
}

/** What an invoice no longer matches in its session */
export type InvoiceMismatch = 'formula' | 'price' | 'discount' | 'payer' | 'paymentMethod' | 'date' | 'practice';

/** Invoiced to patients, or to payers: what was paid and what is still due. */
export interface RecipientTotalsDto {
  invoicedCents: number;
  /** Patients: paid by any means. Payers: « réglée ». */
  collectedCents: number;
  /** Patients: « Non réglé ». Payers: « en attente ». */
  unpaidCents: number;
  count: number;
}

/** Totals of invoices in force (cancelled invoices and credit notes are left out). */
export interface InvoiceTotalsDto {
  /** Paid by patients and by payers (« encaissé ») */
  collectedCents: number;
  /** Not paid yet: patients' « Non réglé » and payers' « en attente » */
  unpaidCents: number;
  count: number;
  /** Patient invoices only */
  byPaymentMethod: Record<PaymentMethod, number>;
  patients: RecipientTotalsDto;
  payers: RecipientTotalsDto;
}

/** GET /invoices?from=&to= (Paris days, both included) */
export interface InvoiceListDto {
  from: string;
  to: string;
  invoices: InvoiceDto[];
  totals: InvoiceTotalsDto & { byMonth: (InvoiceTotalsDto & { month: string })[] };
}

/** GET /patients/:id/invoices (latest first) */
export interface PatientInvoicesDto {
  invoices: InvoiceDto[];
  totals: InvoiceTotalsDto;
}

/** GET /consultations/:id/invoices */
export interface SessionInvoicesDto {
  /** The invoice in force, if the session was invoiced */
  current: InvoiceDto | null;
  mismatches: InvoiceMismatch[];
  /** Cancelled invoices and credit notes of the session, latest first */
  history: InvoiceDto[];
  /** The payer invoice in force that includes the session */
  payerInvoice: { id: string; number: string; payerName: string | null; issuedAt: string } | null;
}

/** GET /invoices/to-issue: a session without an invoice in force */
export interface SessionToInvoiceDto {
  id: string;
  date: string;
  formulaLabel: string | null;
  priceCents: number | null;
  /** What the patient is billed (null without a price) */
  patientCents: number | null;
  paymentMethod: PaymentMethod;
  patient: Pick<PatientDto, 'id' | 'firstName' | 'lastName'>;
}

/** POST /invoices/:id/cancel */
export interface CancelInvoiceDto {
  reason?: string;
}

// ─── Payers (« tiers payant », lot 16) ────────────────────────────────────────

/** A discount or a coverage: an amount in cents, or a percentage (0–100). */
export type ShareKind = 'AMOUNT' | 'PERCENT';

/** How often a payer is billed. */
export type BillingRhythm = 'MONTHLY' | 'EVERY_N_MONTHS' | 'ON_DEMAND';

/** An organisation that pays all or part of some patients' sessions. */
export interface PayerDto {
  id: string;
  practitionerId: string;
  name: string;
  address: string | null;
  zipCode: string | null;
  city: string | null;
  contact: string | null;
  conventionReference: string | null;
  billingRhythm: BillingRhythm;
  /** EVERY_N_MONTHS: N */
  rhythmMonths: number | null;
  notes: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /payers: a payer with its next period to bill and its invoices « en attente ». */
export interface PayerOverviewDto extends PayerDto {
  _count: { coverages: number };
  nextPeriod: {
    from: string;
    to: string;
    /** Its last day is past (never for a payer billed on demand) */
    ended: boolean;
    sessionCount: number;
    totalCents: number;
  };
  pending: { count: number; totalCents: number };
}

export interface CreatePayerDto {
  name: string;
  address?: string | null;
  zipCode?: string | null;
  city?: string | null;
  contact?: string | null;
  conventionReference?: string | null;
  billingRhythm?: BillingRhythm;
  rhythmMonths?: number | null;
  notes?: string | null;
}

export interface UpdatePayerDto extends Partial<CreatePayerDto> {
  /** true: archive; false: offer again */
  archived?: boolean;
}

/** What a payer covers for a patient, per session. */
export interface PatientCoverageDto {
  id: string;
  patientId: string;
  payerId: string;
  payer: { id: string; name: string; archivedAt: string | null };
  kind: ShareKind;
  /** Cents (AMOUNT) or percent (PERCENT) of the net price */
  value: number;
  maxSessions: number | null;
  /** Days, both included */
  startDate: string | null;
  endDate: string | null;
  coverageNumber: string | null;
  /** Sessions it already paid in part */
  coveredSessions: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCoverageDto {
  payerId: string;
  kind: ShareKind;
  value: number;
  maxSessions?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  coverageNumber?: string | null;
}

/** A session « Préparer la facture » shows: nothing medical. */
export interface PayerSessionDto {
  id: string;
  date: string;
  formulaLabel: string | null;
  payerCents: number | null;
  patient: { id: string; firstName: string; lastName: string };
  coverage: { coverageNumber: string | null } | null;
}

/** GET /payers/:id/preview?from=&to= */
export interface PayerPreviewDto {
  from: string;
  to: string;
  sessions: PayerSessionDto[];
  totalCents: number;
}

/** What no longer matches between a payer invoice and its sessions */
export interface PayerInvoiceMismatchesDto {
  deleted: number;
  changed: number;
  added: number;
}

/** GET /payer-invoices: her payer invoices and their credit notes, latest first */
export interface PayerInvoiceListItemDto extends InvoiceDto {
  _count: { lines: number };
  /** Invoices in force only; null when everything still matches */
  mismatches: PayerInvoiceMismatchesDto | null;
}

/** GET /payers/reminders: for the dashboard */
export interface PayerRemindersDto {
  periodsToBill: {
    payer: { id: string; name: string };
    from: string;
    to: string;
    ended: boolean;
    sessionCount: number;
    totalCents: number;
  }[];
  overdueInvoices: {
    id: string;
    number: string;
    payerId: string | null;
    payerName: string | null;
    issuedAt: string;
    amountCents: number;
    days: number;
  }[];
}

// ─── Import of existing patients (her Numbers files) ─────────────────────────

/** One row of the « Suivi » table of her file: a past session. */
export interface PatientImportSessionDto {
  /** As written in the file: « Bilan », « Suivi 3 » */
  label: string;
  /**
   * YYYY-MM-DD. Null in the preview when the file has no readable date: she gives it (or
   * leaves the row out) before importing, the import itself takes only real dates.
   */
  date: string | null;
  /** Preview only: what the date cell holds when it could not be read as a date */
  rawDate?: string | null;
  /** The price written in the « Formule » column, in cents */
  priceCents: number | null;
  paymentMethod: PaymentMethod;
  weightKg: number | null;
  habits: string | null;
  sessionWork: string | null;
  advice: string | null;
  /** The « Aversions » and « Goûts » columns: versions of the medical file, dated by the session */
  aversions: string | null;
  tastes: string | null;
}

/** What one Numbers file becomes. Sent back, possibly corrected, to import it. */
export interface PatientImportDraftDto {
  firstName: string;
  lastName: string;
  sex: Sex | null;
  /** The age written in the file, taken as the age on `ageOn` (the first session) */
  age: number | null;
  ageOn: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  familySituation: string | null;
  profession: string | null;
  gpName: string | null;
  consultationReason: string | null;
  referralSource: string | null;
  heightCm: number | null;
  /** The weight of the « Dossier médical » table: kept only when no session has one */
  weightKg: number | null;
  /** The medical file sections found, dated by the first session */
  file: Partial<Record<FileField, string>>;
  sessions: PatientImportSessionDto[];
}

/** Something to check before importing; `sessionIndex` is the row of `draft.sessions` it is about */
export interface PatientImportWarningDto {
  message: string;
  sessionIndex?: number;
}

/** POST /patients/import/preview: nothing is saved yet */
export interface PatientImportPreviewDto {
  draft: PatientImportDraftDto;
  /** Things to check before importing (dates out of order, incomplete phone…) */
  warnings: PatientImportWarningDto[];
  /** What the file holds that is not imported (invoice sheet, report status…) */
  ignored: string[];
  /** Her patients with the same name */
  duplicates: { id: string; firstName: string; lastName: string }[];
}

// ─── Tables: sort and filters ───────────────────────────────────────────────────

/**
 * Every table of the app and the columns it can be sorted by. The API accepts a sort (in a list
 * query or in her saved preferences) only when its key is listed here for that table: this list
 * is the whitelist, never a field name taken from the request. The API keeps a copy (it cannot
 * import this package at run time); a test checks both stay the same.
 */
export const TABLE_SORT_KEYS = {
  patients: ['name', 'age', 'bmi', 'phone', 'lastAppointmentAt', 'archivedAt'],
  appointments: ['startAt', 'patient', 'formula', 'type', 'duration', 'status'],
  audit: ['createdAt', 'user', 'action', 'entity', 'patientId', 'ipAddress', 'device'],
  invoices: ['number', 'issuedAt', 'patient', 'service', 'amount', 'status'],
  patientInvoices: ['number', 'issuedAt', 'service', 'amount', 'status'],
  payerInvoices: ['number', 'issuedAt', 'payer', 'period', 'amount', 'status'],
  sessions: ['sequence', 'date', 'formula', 'practice', 'payment', 'weight', 'bmi', 'bmrMj', 'bmrKcal'],
  users: ['name', 'email', 'role', 'status', 'twoFactor'],
} as const;

export type TableId = keyof typeof TABLE_SORT_KEYS;
export type TableSortKey<T extends TableId = TableId> = (typeof TABLE_SORT_KEYS)[T][number];
export type SortDir = 'asc' | 'desc';

/** A column and its direction */
export interface TableSort<T extends TableId = TableId> {
  key: TableSortKey<T>;
  dir: SortDir;
}

export function isTableId(value: unknown): value is TableId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TABLE_SORT_KEYS, value);
}

export function isTableSortKey<T extends TableId>(tableId: T, key: unknown): key is TableSortKey<T> {
  return typeof key === 'string' && (TABLE_SORT_KEYS[tableId] as readonly string[]).includes(key);
}

/** The sort saved for a table, if it is still a valid one (a column may have gone since). */
export function validTableSort<T extends TableId>(tableId: T, value: unknown): TableSort<T> | null {
  if (!value || typeof value !== 'object') return null;
  const { key, dir } = value as { key?: unknown; dir?: unknown };
  if (!isTableSortKey(tableId, key) || (dir !== 'asc' && dir !== 'desc')) return null;
  return { key, dir };
}

/**
 * Her display preferences (user_preferences.ui). `tables`: the sort of each table, kept across
 * sign-ins (filters are not kept). `layouts`: her layout of the tabs of the patient's file. Every change keeps
 * the keys it does not know.
 */
export interface UiPreferences {
  tables?: { [T in TableId]?: TableSort<T> };
  /** Her layout of each customisable tab of the patient's file (see PATIENT_LAYOUTS) */
  layouts?: { [T in LayoutTab]?: { blocks: LayoutBlock[] } } & Record<string, unknown>;
  [key: string]: unknown;
}

/** PATCH /me/preferences/table-sort. `none`: back to the table's default order. */
export interface UpdateTableSortDto {
  tableId: TableId;
  key: string;
  dir: SortDir | 'none';
}

// ─── Layouts of the patient's file ──────────────────────────────────────────────

/**
 * Width of a block on a wide screen, on a 12-column grid: S a third, M a half, L two thirds, full
 * the whole width. On a phone every block takes the whole width.
 */
export const LAYOUT_SIZES = ['S', 'M', 'L', 'full'] as const;
export type LayoutSize = (typeof LAYOUT_SIZES)[number];

/** One block of a customisable tab, as the app defines it. */
export interface LayoutBlockDef {
  id: string;
  /** Its name in « Personnaliser » */
  title: string;
  /** The widths it may take (a chart is never a third wide) */
  sizes: readonly LayoutSize[];
  /** Its width by default */
  size: LayoutSize;
  /** Hidden by default (shown again in « Personnaliser ») */
  hidden: boolean;
  /** Can be hidden: never the safety-critical ones (allergies) */
  hideable: boolean;
}

const ANY_SIZE = ['S', 'M', 'L', 'full'] as const;
const NOT_SMALL = ['M', 'L', 'full'] as const;

/**
 * The customisable tabs of the patient's file and their blocks, in their default order: the
 * defaults give the layout the tabs had before they could be customised. This list is the
 * whitelist of every layout the API accepts. The API keeps a copy (it cannot import this package
 * at run time); a test checks both stay the same. A new block (a custom metric chart, later) is
 * added here and in the API copy: saved layouts get it at its default place.
 */
export const PATIENT_LAYOUTS = {
  recapitulatif: [
    { id: 'allergies', title: 'Allergies', sizes: ['full'], size: 'full', hidden: false, hideable: false },
    { id: 'identity', title: 'Patient', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'keyFigures', title: 'Chiffres clés', sizes: NOT_SMALL, size: 'L', hidden: false, hideable: true },
    { id: 'lastSession', title: 'Dernière séance', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'aversions', title: 'Aversions et goûts', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'todo', title: 'À faire et prise en charge', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'gpReports', title: 'Compte rendu au médecin', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
  ],
  dossier: [
    { id: 'identity', title: 'Patient', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'baseMeasures', title: 'Mesures', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'file:HEALTH', title: 'Santé, maladies', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:FAMILY_HISTORY', title: 'Antécédents familiaux', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:PSYCHOLOGY', title: 'Psy', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:PHYSICAL_ACTIVITY', title: 'Activité physique et sportive', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:WEIGHT_HISTORY', title: 'Histoire du poids et régimes', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:ALLERGIES', title: 'Allergies', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: false },
    { id: 'file:BLOOD_GLUCOSE', title: 'Glycémie', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:CHOLESTEROL_TRIGLYCERIDES', title: 'Cholestérol et triglycérides', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:AVERSIONS', title: 'Aversions', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:TASTES', title: 'Goûts', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
  ],
  mesures: [
    { id: 'weight', title: 'Poids', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'bmi', title: 'IMC', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'corpulence', title: 'IMC de l’enfant selon l’âge', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'height', title: 'Taille', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'extras', title: 'Mesures complémentaires', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'timeline', title: 'Toutes les mesures', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
  ],
  // The admin's security dashboard (Journal d’accès › Surveillance): not a patient's file, same grid
  audit: [
    { id: 'activity', title: 'Activité par jour', sizes: NOT_SMALL, size: 'L', hidden: false, hideable: true },
    { id: 'topPatients', title: 'Dossiers les plus consultés', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'heatmap', title: 'Heures d’activité', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'networks', title: 'Réseaux', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'users', title: 'Utilisateurs', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'history', title: 'Historique des actions', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
  ],
  // Her charts on the home dashboard: only the ones she pins
  charts: [],
} as const satisfies Record<string, readonly LayoutBlockDef[]>;

export type LayoutTab = keyof typeof PATIENT_LAYOUTS;
export type LayoutBlockId<T extends LayoutTab = LayoutTab> = (typeof PATIENT_LAYOUTS)[T][number]['id'];

/** One block as she arranged it: the order is the array's. A chart she pinned carries its chart. */
export interface LayoutBlock {
  id: string;
  size: LayoutSize;
  hidden: boolean;
  chart?: ChartTile;
}

/** The tabs whose grid also takes the charts she pins (« chart:… » blocks) */
export const CHART_LAYOUT_TABS: readonly LayoutTab[] = ['audit', 'charts'];
export const CHART_BLOCK_ID = /^chart:[a-z0-9]{1,24}$/;
export const MAX_CHART_TILES = 20;

/** A pinned chart's block: its title is the chart's, never a third wide */
export function chartBlockDef(id: string, chart: ChartTile): LayoutBlockDef {
  return { id, title: chart.title, sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true };
}

/** A block of a tab with its definition and how she arranged it */
export interface ResolvedLayoutBlock extends LayoutBlock {
  def: LayoutBlockDef;
}

export function isLayoutTab(value: unknown): value is LayoutTab {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PATIENT_LAYOUTS, value);
}

export function layoutBlockDef(tab: LayoutTab, id: unknown): LayoutBlockDef | undefined {
  return (PATIENT_LAYOUTS[tab] as readonly LayoutBlockDef[]).find((b) => b.id === id);
}

/**
 * Her saved layout of a tab, keeping only what is still valid: unknown or repeated blocks are
 * dropped, a width the block no longer takes goes back to its default, a block that can no longer
 * be hidden is shown. Null when nothing usable is saved.
 */
export function readLayout(tab: LayoutTab, value: unknown): LayoutBlock[] | null {
  const blocks = value && typeof value === 'object' ? (value as { blocks?: unknown }).blocks : undefined;
  if (!Array.isArray(blocks)) return null;
  const seen = new Set<string>();
  const result: LayoutBlock[] = [];
  for (const raw of blocks) {
    if (!raw || typeof raw !== 'object') continue;
    const { id, size, hidden, chart: rawChart } = raw as { id?: unknown; size?: unknown; hidden?: unknown; chart?: unknown };
    const chart = readChartTile(rawChart);
    if (CHART_LAYOUT_TABS.includes(tab) && typeof id === 'string' && CHART_BLOCK_ID.test(id) && chart) {
      if (seen.has(id)) continue;
      seen.add(id);
      const def = chartBlockDef(id, chart);
      result.push({ id, size: def.sizes.includes(size as LayoutSize) ? (size as LayoutSize) : def.size, hidden: hidden === true, chart });
      continue;
    }
    const def = layoutBlockDef(tab, id);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    result.push({
      id: def.id,
      size: def.sizes.includes(size as LayoutSize) ? (size as LayoutSize) : def.size,
      hidden: def.hideable ? (typeof hidden === 'boolean' ? hidden : def.hidden) : false,
    });
  }
  return result.length > 0 ? result : null;
}

/** The default layout of a tab */
export function defaultLayout(tab: LayoutTab): ResolvedLayoutBlock[] {
  return (PATIENT_LAYOUTS[tab] as readonly LayoutBlockDef[]).map((def) => ({
    id: def.id,
    size: def.size,
    hidden: def.hidden,
    def,
  }));
}

/**
 * The layout of a tab: her saved one (see readLayout) with every block the app has added since,
 * each put back after the block it follows by default (first if none of those is there).
 */
export function mergeLayout(tab: LayoutTab, saved: unknown): ResolvedLayoutBlock[] {
  const kept = readLayout(tab, saved);
  if (!kept) return defaultLayout(tab);
  const result: ResolvedLayoutBlock[] = kept.map((block) => ({
    ...block,
    def: block.chart ? chartBlockDef(block.id, block.chart) : layoutBlockDef(tab, block.id)!,
  }));
  const defaults = defaultLayout(tab);
  defaults.forEach((block, index) => {
    if (result.some((b) => b.id === block.id)) return;
    let at = 0;
    for (let i = index - 1; i >= 0; i--) {
      const before = result.findIndex((b) => b.id === defaults[i].id);
      if (before >= 0) {
        at = before + 1;
        break;
      }
    }
    result.splice(at, 0, block);
  });
  return result;
}

/** Whether a layout is the tab's default one (then nothing needs saving) */
export function isDefaultLayout(tab: LayoutTab, blocks: readonly LayoutBlock[]): boolean {
  const defaults = defaultLayout(tab);
  return (
    blocks.length === defaults.length &&
    blocks.every((b, i) => b.id === defaults[i].id && b.size === defaults[i].size && b.hidden === defaults[i].hidden)
  );
}

/** PATCH /me/preferences/layout. `blocks: null`: back to the tab's default layout. */
export interface UpdateLayoutDto {
  tab: LayoutTab;
  blocks: LayoutBlock[] | null;
}

/** POST /patients/search: the search term, the column filters and the sort. Ages in years. */
export interface PatientSearchDto {
  page?: number;
  limit?: number;
  archived?: boolean;
  search?: string;
  sort?: TableSortKey<'patients'>;
  dir?: SortDir;
  name?: string;
  phone?: string;
  ageMin?: number;
  ageMax?: number;
  bmiMin?: number;
  bmiMax?: number;
  /** Days (YYYY-MM-DD), both included */
  lastAppointmentFrom?: string;
  lastAppointmentTo?: string;
  archivedFrom?: string;
  archivedTo?: string;
}

/** POST /appointments/search (the list view). `from`/`to`: ISO instants. */
export interface AppointmentSearchDto {
  page?: number;
  limit?: number;
  sort?: TableSortKey<'appointments'>;
  dir?: SortDir;
  from?: string;
  to?: string;
  statuses?: AppointmentStatus[];
  types?: AppointmentType[];
  patient?: string;
  /** Labels of formulas, as GET /appointments/formula-labels gives them */
  formulas?: string[];
  durationMin?: number;
  durationMax?: number;
}

// ─── Patient export (right of access) ───────────────────────────────────────────

/**
 * GET /patients/:id/export: everything stored about a patient (RGPD art. 15, nLPD art. 25),
 * clinical texts in clear, oldest records first. Dates are ISO strings; amounts in cents.
 */
export interface PatientExportDto {
  firstName: string;
  lastName: string;
  sex: `${Sex}` | null;
  dateOfBirth: string | null;
  birthDateEstimated: boolean;
  email: string | null;
  phone: string | null;
  address: string | null;
  zipCode: string | null;
  city: string | null;
  familySituation: string | null;
  profession: string | null;
  gpName: string | null;
  consultationReason: string | null;
  referralSource: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  practitioner: { firstName: string; lastName: string; practice: { practiceName: string | null } | null };
  consents: { type: string; version: string; givenAt: string; revokedAt: string | null; evidence: string | null }[];
  appointments: {
    startAt: string;
    duration: number;
    type: `${AppointmentType}`;
    status: `${AppointmentStatus}`;
    reason: string | null;
    cancelReason: string | null;
  }[];
  consultations: {
    date: string;
    formulaLabel: string | null;
    habits: string | null;
    sessionWork: string | null;
    advice: string | null;
    priceCents: number | null;
    discountCents: number | null;
    discountReason: string | null;
    payerCents: number | null;
    patientCents: number | null;
    paymentMethod: `${PaymentMethod}`;
    payer: { name: string } | null;
    invoiceLines: { amountCents: number; invoice: { number: string; issuedAt: string; currency: Currency } }[];
  }[];
  measurements: { measuredAt: string; type: string; value: number; note: string | null }[];
  fileEntries: { date: string; field: `${FileField}`; content: string }[];
  lifeEvents: { date: string; category: string | null; title: string }[];
  gpReports: { date: string; status: `${GpReportStatus}`; sentAt: string | null; content: string }[];
  documents: { createdAt: string; name: string; type: `${DocumentType}`; description: string | null }[];
  tasks: { createdAt: string; title: string; description: string | null; status: `${TaskStatus}`; dueAt: string | null }[];
  coverages: {
    payer: { name: string };
    kind: ShareKind;
    value: number;
    maxSessions: number | null;
    startDate: string | null;
    endDate: string | null;
    coverageNumber: string | null;
  }[];
  invoices: {
    number: string;
    type: `${InvoiceType}`;
    issuedAt: string;
    serviceLabel: string;
    serviceDate: string;
    amountCents: number;
    currency: Currency;
    paymentMethod: `${PaymentMethod}`;
    cancelledAt: string | null;
  }[];
}
