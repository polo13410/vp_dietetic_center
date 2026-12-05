import { registerDecorator, type ValidationOptions } from 'class-validator';

/** Luhn checksum (used by SIREN and SIRET numbers). */
export function passesLuhn(digits: string): boolean {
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

/** A SIRET: 14 digits whose Luhn checksum is right. */
export function isValidSiret(value: string): boolean {
  return /^\d{14}$/.test(value) && passesLuhn(value);
}

/** An ADELI number: 9 digits. */
export function isValidAdeli(value: string): boolean {
  return /^\d{9}$/.test(value);
}

/** An RPPS number: 11 digits. */
export function isValidRpps(value: string): boolean {
  return /^\d{11}$/.test(value);
}

/** Removes spaces, dots and dashes people type to group digits ("123 456 789 00012"). */
export function digitsOnly(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(/[\s.-]/g, '') : value;
}

function validator(name: string, check: (value: string) => boolean, message: string) {
  return (options?: ValidationOptions) => (object: object, propertyName: string) =>
    registerDecorator({
      name,
      target: object.constructor,
      propertyName,
      options: { message, ...options },
      validator: { validate: (value: unknown) => typeof value === 'string' && check(value) },
    });
}

export const IsSiret = validator(
  'isSiret',
  isValidSiret,
  'Ce SIRET n’est pas valide : vérifiez ses 14 chiffres sur votre avis de situation Insee.',
);

export const IsAdeli = validator('isAdeli', isValidAdeli, 'Le numéro ADELI compte 9 chiffres.');

export const IsRpps = validator('isRpps', isValidRpps, 'Le numéro RPPS compte 11 chiffres.');

/** A GLN (Swiss health professionals): 13 digits whose GS1 check digit is right. */
export function isValidGln(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  const sum = [...value.slice(0, 12)].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(value[12]);
}

/** An RCC/ZSR number (SASIS): a letter and 6 digits, "H123456". */
export function isValidRcc(value: string): boolean {
  return /^[A-Z]\d{6}$/.test(value);
}

/** "h 1234.56" → "H123456" */
export function rccOnly(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(/[\s.-]/g, '').toUpperCase() : value;
}

export const IsGln = validator(
  'isGln',
  isValidGln,
  'Ce GLN n’est pas valide : vérifiez ses 13 chiffres (il commence par 76) dans le registre MedReg/NAREG.',
);

export const IsRcc = validator('isRcc', isValidRcc, 'Le numéro RCC compte une lettre et 6 chiffres, par exemple H123456.');
