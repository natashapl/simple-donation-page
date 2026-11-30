/**
 * Editing a configuration file without losing anything in it. Used by the local
 * setup tool: only the setting being changed is written, so settings the tool
 * does not know about survive a round trip.
 */
import { newestFirst } from '../donations.ts';
import { ConfigError, parseConfig, type ConfigIssue } from './load.ts';

export type RawConfig = Record<string, unknown>;

function isObject(value: unknown): value is RawConfig {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getSetting(config: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (isObject(value) ? value[key] : undefined), config);
}

/**
 * Returns a copy with one setting changed. `undefined` removes it, along with
 * any section that is left empty.
 */
export function setSetting(config: RawConfig, path: string, value: unknown): RawConfig {
  const [key = '', ...rest] = path.split('.');
  const copy: RawConfig = { ...config };
  let next = value;
  if (rest.length > 0) {
    const child = copy[key];
    const section = setSetting(isObject(child) ? child : {}, rest.join('.'), value);
    next = Object.keys(section).length > 0 ? section : undefined;
  }
  if (next === undefined) delete copy[key];
  else copy[key] = next;
  return copy;
}

/** Reads an imported file. Throws an explanation if it cannot be edited. */
export function readConfigFile(source: string): RawConfig {
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^﻿/, ''));
  } catch (error) {
    throw new ConfigError([`The file is not valid JSON. ${(error as Error).message}`]);
  }
  if (!isObject(value)) {
    throw new ConfigError(['The file must contain a JSON object, starting with "{".']);
  }
  return value;
}

export function writeConfigFile(config: RawConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

const SECRET = /secret|token|passw(or)?d|api[_-]?key|credential|authorization|private[_-]?key/i;

/** Settings whose names suggest a secret, which never belongs in this file. */
export function secretSettings(value: unknown, path: string[] = []): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => secretSettings(item, [...path, String(index)]));
  }
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    SECRET.test(key) ? [[...path, key].join('.')] : secretSettings(child, [...path, key]),
  );
}

/** The typed figures, each of which has a place among the donation records. */
const TYPED = ['raised', 'donationCount', 'asOf', 'recentDonations'];

/** True when a file holds any typed figure or listed donation. */
export function hasTypedFigures(config: RawConfig): boolean {
  return TYPED.some((key) => getSetting(config, `manual.${key}`) !== undefined);
}

/**
 * Moves typed figures to donation records without changing what the page says:
 * the figures become the opening balance, and every listed donation is marked as
 * included in it, so none is added again. Only ever done when the owner asks.
 * Needs "manual.asOf": no date is invented. The caller checks the figures first.
 */
export function toCalculatedTotals(config: RawConfig): RawConfig {
  const figure = (key: string) => getSetting(config, `manual.${key}`);
  const date = figure('asOf');
  if (config['donations'] !== undefined || typeof date !== 'string') {
    throw new Error('These figures cannot be switched.');
  }
  const amount = figure('raised');
  const count = figure('donationCount');
  const listed = figure('recentDonations');
  const records = newestFirst(
    (Array.isArray(listed) ? listed : []).filter(isObject) as (RawConfig & { date?: string })[],
  ).map((entry) => ({ ...entry, inOpeningBalance: true }));
  const donations = {
    openingBalance: {
      ...(amount === undefined ? {} : { amount }),
      ...(count === undefined ? {} : { count }),
      date,
    },
    ...(records.length > 0 ? { records } : {}),
  };

  const manual = config['manual'];
  const rest = Object.entries(isObject(manual) ? manual : {}).filter(
    ([key]) => !TYPED.includes(key),
  );
  const next: RawConfig = {};
  // The records take the figures' place in the file.
  for (const [key, value] of Object.entries(config)) {
    if (key !== 'manual') {
      next[key] = value;
      continue;
    }
    if (rest.length > 0) next[key] = Object.fromEntries(rest);
    next['donations'] = donations;
  }
  return next;
}

export interface Review {
  errors: ConfigIssue[];
  warnings: string[];
}

/** Everything to tell the owner about a configuration before they download it. */
export function reviewConfig(config: RawConfig): Review {
  const errors: ConfigIssue[] = secretSettings(config).map((path) => ({
    path,
    message:
      'This looks like a secret. Remove it from the file; secrets belong in server environment variables.',
  }));
  const warnings: string[] = [];
  try {
    warnings.push(...parseConfig(config).warnings);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    errors.push(...error.issues);
  }
  return { errors, warnings };
}

const EMAIL = /^[^\s@:/?]+@[^\s@:/?]+\.[^\s@:/?]+$/;
const BARE_ADDRESS = /^([a-z0-9-]+\.)+[a-z]{2,}([/?#]\S*)?$/i;

/**
 * Adds "https://" to an address typed without it, such as "www.example.org".
 * Anything else is returned unchanged, so that validation can report it.
 */
export function webAddress(input: string): string {
  const value = input.trim();
  return BARE_ADDRESS.test(value) ? `https://${value}` : value;
}

/** A contact link may also be typed as a plain email address. */
export function contactAddress(input: string): string {
  const value = input.trim();
  return EMAIL.test(value) ? `mailto:${value}` : webAddress(value);
}

/**
 * Turns "$yourcashtag" or "cash.app/$yourcashtag" into a Cash App link. A name without
 * the "$" is left alone: guessing could send money to someone else.
 */
export function cashAppLink(input: string): string {
  const value = input.trim();
  if (/^\$[A-Za-z0-9_-]+$/.test(value)) return `https://cash.app/${value}`;
  const link = /^(?:https?:\/\/)?(?:www\.)?cash\.app\/(\$[A-Za-z0-9_-]+)\/?$/i.exec(value);
  return link?.[1] ? `https://cash.app/${link[1]}` : value;
}
