/**
 * Money is held as integer minor units (cents, pence, yen). Amounts enter as
 * decimal strings and are never converted through floating point.
 */

// ISO 4217 currencies whose minor unit is not 1/100. A fixed table keeps
// conversion identical on every runtime, whatever its locale data says.
const EXPONENTS: Record<string, number> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  CLF: 4,
  UYW: 4,
};

/** Largest accepted amount. Far above any real goal and safely below 2^53. */
export const MAX_MINOR = 1_000_000_000_000_000;

export function isCurrencyCode(code: string): boolean {
  return Intl.supportedValuesOf('currency').includes(code);
}

export function currencyExponent(currency: string): number {
  return EXPONENTS[currency] ?? 2;
}

/** Converts a plain decimal string such as "60000.00" to minor units. */
export function parseAmount(input: string, currency: string): number {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input);
  if (!match) {
    throw new Error(
      `"${input}" is not a plain amount. Use digits with an optional decimal point, such as "2500" or "2500.50" (no commas or symbols).`,
    );
  }
  const exponent = currencyExponent(currency);
  const whole = match[1] ?? '';
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (fraction.length > exponent) {
    throw new Error(
      `"${input}" has more decimal places than ${currency} allows (${String(exponent)}).`,
    );
  }
  const minor = Number(whole + fraction.padEnd(exponent, '0'));
  if (!Number.isSafeInteger(minor) || minor > MAX_MINOR) {
    throw new Error(`"${input}" is too large.`);
  }
  return minor;
}

/** Exact decimal representation of an amount in minor units. */
export function toDecimalString(minor: number, currency: string): string {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new Error(`Invalid minor unit amount: ${String(minor)}`);
  }
  const exponent = currencyExponent(currency);
  if (exponent === 0) return String(minor);
  const digits = String(minor).padStart(exponent + 1, '0');
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

/** Formats an amount, omitting the decimals when it is a whole number. */
export function formatMoney(minor: number, currency: string, locale: string): string {
  const exponent = currencyExponent(currency);
  const digits = minor % 10 ** exponent === 0 ? 0 : exponent;
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // Intl formats decimal strings without rounding them through a double.
  return formatter.format(toDecimalString(minor, currency) as Intl.StringNumericLiteral);
}
