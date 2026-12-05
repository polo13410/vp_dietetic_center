import { currencySymbol, formatMoney, stripCurrency } from './money';
/**
 * Checks and formats of the settings page. The checks mirror the API's
 * (apps/api/src/common/validation/identifiers.ts) so mistakes show before saving.
 */

/** Removes the spaces, dots and dashes used to group digits. */
export function digitsOnly(value: string): string {
  return value.replace(/[\s.-]/g, '');
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export function siretError(value: string): string | null {
  const digits = digitsOnly(value);
  if (!/^\d{14}$/.test(digits)) return 'Le SIRET compte 14 chiffres.';
  if (!passesLuhn(digits)) {
    return 'Ce SIRET n’est pas valide : vérifiez ses 14 chiffres sur votre avis de situation Insee.';
  }
  return null;
}

export function adeliError(value: string): string | null {
  return /^\d{9}$/.test(digitsOnly(value)) ? null : 'Le numéro ADELI compte 9 chiffres.';
}

export function rppsError(value: string): string | null {
  return /^\d{11}$/.test(digitsOnly(value)) ? null : 'Le numéro RPPS compte 11 chiffres.';
}

/** GLN (Switzerland): 13 digits whose GS1 check digit is right, same check as the API. */
export function glnError(value: string): string | null {
  const gln = digitsOnly(value);
  const sum = [...gln.slice(0, 12)].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return /^\d{13}$/.test(gln) && (10 - (sum % 10)) % 10 === Number(gln[12])
    ? null
    : 'Ce GLN n’est pas valide : vérifiez ses 13 chiffres (il commence par 76) dans le registre MedReg/NAREG.';
}

/** « h 1234.56 » → « H123456 » */
export const rccOnly = (value: string) => digitsOnly(value).toUpperCase();

export function rccError(value: string): string | null {
  return /^[A-Z]\d{6}$/.test(rccOnly(value)) ? null : 'Le numéro RCC compte une lettre et 6 chiffres, par exemple H123456.';
}

/** Same bound as the API: a signature image is small. */
export const MAX_SIGNATURE_BYTES = 500 * 1024;

/** Why this file cannot be her signature, or null if it can. */
export function signatureFileError(file: { type: string; size: number }): string | null {
  if (file.type !== 'image/png') return 'La signature doit être une image PNG.';
  if (file.size > MAX_SIGNATURE_BYTES) return 'L’image de la signature ne doit pas dépasser 500 Ko.';
  return null;
}

export function zipCodeError(value: string): string | null {
  return /^\d{4,5}$/.test(value) ? null : 'Le code postal compte 5 chiffres en France, 4 en Suisse.';
}

export function phoneError(value: string): string | null {
  return /^\+?[\d\s.()-]{6,20}$/.test(value) ? null : 'Le numéro de téléphone n’est pas valide.';
}

/** "60", "60,5" or "60,50 €" → 6050 cents; null when empty; undefined when not a price. */
export function parseEuros(value: string): number | null | undefined {
  const text = stripCurrency(value).replace(',', '.');
  if (text === '') return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(text)) return undefined;
  const cents = Math.round(Number(text) * 100);
  return cents <= 1_000_000 ? cents : undefined;
}

export function priceError(value: string): string | null {
  return parseEuros(value) === undefined
    ? `Indiquez un prix, par exemple 60 ou 52,50 (10 000 ${currencySymbol()} au plus).`
    : null;
}

/** 6000 → "60", 5250 → "52,50": how the price is typed back in the field. */
export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace('.', ',');
}

/** 6000 → "60 €", 5250 → "52,50 €". */
export function formatEuros(cents: number): string {
  return formatMoney(cents, undefined, cents % 100 === 0 ? 0 : 2);
}

/** "14 h 32" (docs/DESIGN.md § 7). */
export function formatTime(date: Date): string {
  return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, '0')}`;
}

/** A duration typed in minutes: a whole number from 15 minutes to 8 hours (same as the API). */
export function durationError(value: string): string | null {
  if (!/^\d+$/.test(value.trim())) return 'Indiquez la durée en minutes, par exemple 45.';
  const minutes = Number(value);
  if (minutes < 15) return 'Comptez au moins 15 minutes.';
  if (minutes > 480) return 'La durée ne peut pas dépasser 8 heures.';
  return null;
}

/** 45 → "45 min", 60 → "1 h", 90 → "1 h 30". */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}

/** "12 rue des Oliviers, 13100 Aix-en-Provence", or null when nothing is filled in. */
export function addressLine(place: { address: string | null; zipCode: string | null; city: string | null }) {
  const town = [place.zipCode, place.city].filter(Boolean).join(' ');
  return [place.address, town].filter(Boolean).join(', ') || null;
}
