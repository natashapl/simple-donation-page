import { describe, expect, it } from 'vitest';
import {
  currencyExponent,
  formatMoney,
  isCurrencyCode,
  parseAmount,
  toDecimalString,
} from '../../src/core/money.ts';

describe('parseAmount', () => {
  it.each([
    ['60000', 'USD', 6_000_000],
    ['60000.00', 'USD', 6_000_000],
    ['0.01', 'USD', 1],
    ['0.1', 'USD', 10],
    ['19.99', 'USD', 1999],
    ['1500', 'JPY', 1500],
    ['1500.00', 'JPY', 1500],
    ['1.234', 'KWD', 1234],
    ['0', 'USD', 0],
  ])('converts %s %s without floating point error', (input, currency, minor) => {
    expect(parseAmount(input, currency)).toBe(minor);
  });

  it.each(['', '1,000', '$5', '-5', '5.', '.5', '1e3', ' 5', 'NaN'])('rejects "%s"', (input) => {
    expect(() => parseAmount(input, 'USD')).toThrow(/plain amount/);
  });

  it('rejects more decimal places than the currency has', () => {
    expect(() => parseAmount('1.005', 'USD')).toThrow(/decimal places/);
    expect(() => parseAmount('1.5', 'JPY')).toThrow(/decimal places/);
  });

  it('rejects amounts too large to hold exactly', () => {
    expect(() => parseAmount('100000000000000000', 'USD')).toThrow(/too large/);
  });
});

describe('formatting', () => {
  it('knows minor units and currency codes', () => {
    expect(currencyExponent('USD')).toBe(2);
    expect(currencyExponent('JPY')).toBe(0);
    expect(currencyExponent('BHD')).toBe(3);
    expect(isCurrencyCode('EUR')).toBe(true);
    expect(isCurrencyCode('ZZZ')).toBe(false);
  });

  it('produces exact decimal strings', () => {
    expect(toDecimalString(5, 'USD')).toBe('0.05');
    expect(toDecimalString(5, 'JPY')).toBe('5');
    expect(toDecimalString(5, 'KWD')).toBe('0.005');
    expect(() => toDecimalString(1.5, 'USD')).toThrow();
    expect(() => toDecimalString(-1, 'USD')).toThrow();
  });

  it('drops decimals only for whole amounts', () => {
    expect(formatMoney(47_700, 'USD', 'en-US')).toBe('$477');
    expect(formatMoney(47_750, 'USD', 'en-US')).toBe('$477.50');
    expect(formatMoney(6_000_000, 'USD', 'en-US')).toBe('$60,000');
    expect(formatMoney(1500, 'JPY', 'en-US')).toBe('¥1,500');
    expect(formatMoney(123_456, 'EUR', 'de-DE')).toBe('1.234,56 €');
  });

  it('keeps every digit of large amounts', () => {
    expect(formatMoney(999_999_999_999_999, 'USD', 'en-US')).toBe('$9,999,999,999,999.99');
  });
});
