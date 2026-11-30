import { contrastProblems, resolveColors } from '../appearance/palettes.ts';
import { donationWarnings, unlikelyDate } from '../donations.ts';
import { strings } from '../strings.ts';
import { configSchema, isDemonstration, PAYMENT_METHODS, type SiteConfig } from './schema.ts';

export interface ConfigIssue {
  /** Dotted setting name such as "site.url"; empty for the file as a whole. */
  path: string;
  message: string;
}

export class ConfigError extends Error {
  readonly problems: string[];
  readonly issues: ConfigIssue[];

  constructor(issues: (ConfigIssue | string)[]) {
    const structured = issues.map((issue) =>
      typeof issue === 'string' ? { path: '', message: issue } : issue,
    );
    const problems = structured.map(({ path, message }) =>
      path ? `${path}: ${message}` : message,
    );
    super(`The site configuration is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
    this.issues = structured;
  }
}

function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>((result, part) => {
    if (typeof part === 'number') return `${result}[${String(part)}]`;
    return result ? `${result}.${String(part)}` : String(part);
  }, '');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Settings present in the input that the schema does not recognise. */
function unknownSettings(input: unknown, parsed: unknown, path: PropertyKey[] = []): string[] {
  if (Array.isArray(input) && Array.isArray(parsed)) {
    return input.flatMap((item, index) => unknownSettings(item, parsed[index], [...path, index]));
  }
  if (!isObject(input) || !isObject(parsed)) return [];
  return Object.entries(input).flatMap(([key, value]) => {
    if (path.length === 0 && key === '$schema') return [];
    if (!Object.hasOwn(parsed, key)) return [formatPath([...path, key])];
    return unknownSettings(value, parsed[key], [...path, key]);
  });
}

function paymentAdvice(config: SiteConfig): string[] {
  const { method, paypal, cashapp } = config.payment;
  const offered: readonly string[] = PAYMENT_METHODS[method];
  const demo = isDemonstration(config.payment);
  const warnings: string[] = [];
  if (offered.includes('paypal')) {
    if (demo && paypal.donationUrl !== undefined) {
      warnings.push('payment.paypal.donationUrl is not used while the environment is "demo".');
    }
    if (demo && method === 'both') {
      warnings.push(
        'The PayPal environment is "demo", so the page shows no payment buttons at all, Cash App included.',
      );
    }
    if (paypal.environment === 'sandbox') {
      warnings.push(
        method === 'both'
          ? 'The PayPal environment is "sandbox": PayPal donations on this page are not real, but Cash App payments are.'
          : 'The PayPal environment is "sandbox": donations made on this page are not real.',
      );
    }
  }
  if (offered.includes('cashapp') && config.site.currency !== 'USD') {
    warnings.push(
      `Cash App payments are in US dollars, but site.currency is "${config.site.currency}". Set it to "USD" or choose PayPal only.`,
    );
  }
  if (method === 'both') {
    for (const [provider, { buttonLabel }] of [
      ['paypal', paypal],
      ['cashapp', cashapp],
    ] as const) {
      const text = strings.providers[provider];
      if (buttonLabel !== undefined && !text.namesService.test(buttonLabel)) {
        warnings.push(
          `payment.${provider}.buttonLabel does not name its service, which two buttons need, so "${text.buttonLabel}" is shown.`,
        );
      }
    }
  }
  const live = !demo && (offered.includes('cashapp') || paypal.environment === 'production');
  if (live && !config.links.contact) {
    warnings.push('Add links.contact so that donors have a way to reach you.');
  }
  return warnings;
}

/** Today where the page is built, as YYYY-MM-DD. */
function localDay(now = new Date()): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function figureAdvice(config: SiteConfig, today: string): string[] {
  const { manual, donations, site } = config;
  const { raised, donationCount, asOf, recentDonations } = manual;
  if (config.mode === 'tracked') {
    const typed = raised ?? donationCount ?? asOf ?? donations;
    return typed === undefined && recentDonations.length === 0
      ? []
      : [
          'The figures under "manual" and "donations" are not shown while automatic tracking is enabled: the totals come from Google Sheets.',
        ];
  }
  if (donations) return donationWarnings(donations, site.currency, today);
  return [
    ...unlikelyDate('"Figures as of"', asOf, today),
    ...recentDonations.flatMap((donation, index) =>
      unlikelyDate(`Recent donation ${String(index + 1)}`, donation.date, today),
    ),
  ];
}

function advice(config: SiteConfig, today: string): string[] {
  const warnings: string[] = [];
  const { page, goal, manual, donations, sections, appearance } = config;
  if (page.type === 'general' && goal) {
    warnings.push('goal is ignored on a general support page.');
  }
  if (page.type === 'fundraiser' && !goal) {
    warnings.push('This fundraiser has no goal, so no progress bar is shown.');
  }
  const listed = [...manual.recentDonations, ...(donations?.records ?? [])];
  if (!sections.recognition && listed.some((donation) => donation.name)) {
    warnings.push('sections.recognition is off, so every recent donation is shown as anonymous.');
  }
  for (const mode of ['light', 'dark'] as const) {
    const overrides = appearance.colorOverrides[mode];
    if (Object.keys(overrides).length === 0) continue;
    for (const problem of contrastProblems(resolveColors(appearance.palette, mode, overrides))) {
      warnings.push(`Low contrast in ${mode} theme: ${problem}.`);
    }
  }
  if (config.site.url === undefined) {
    warnings.push(
      'site.url is not set yet. Before publishing, add your website URL: run "npm run setup" again, or add "url" under "site" in site.config.json. Until then your website has no preferred address or social preview image, and it must be published at the top of its domain, not in a folder.',
    );
  }
  warnings.push(...paymentAdvice(config), ...figureAdvice(config, today));
  return warnings;
}

export function parseConfig(
  input: unknown,
  today = localDay(),
): { config: SiteConfig; warnings: string[] } {
  const result = configSchema.safeParse(input);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => ({
        path: formatPath(issue.path),
        message: issue.message,
      })),
    );
  }
  const unknown = unknownSettings(input, result.data).map(
    (path) => `Unknown setting "${path}" is not used.`,
  );
  return { config: result.data, warnings: [...unknown, ...advice(result.data, today)] };
}

export function parseConfigText(source: string): { config: SiteConfig; warnings: string[] } {
  let input: unknown;
  try {
    input = JSON.parse(source.replace(/^﻿/, ''));
  } catch (error) {
    throw new ConfigError([`The file is not valid JSON. ${(error as Error).message}`]);
  }
  return parseConfig(input);
}
