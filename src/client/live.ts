/**
 * Fills a tracked page with current totals: one request for each visit, no
 * polling. If it fails, the last totals this browser saw are shown and marked.
 * Donating never depends on any of this.
 */
import { figures, figureStrings, type FigureSettings, type Totals } from '../core/figures.ts';
import {
  liveStrings,
  readStored,
  readSummary,
  toStore,
  type PublicDonation,
} from '../core/live.ts';
import { formatMoney } from '../core/money.ts';
import { formatDate } from '../core/text.ts';

interface Live {
  endpoint: string;
  currency: string;
  locale: string;
  /** Null on a page that shows no totals. */
  totals: FigureSettings | null;
  /** Show the names that were sent. */
  recognition: boolean;
  /** The most recent donations to list; 0 for none. */
  recentCount: number;
}

const data = document.querySelector<HTMLElement>('[data-live]')?.dataset['live'];
if (data) void start(JSON.parse(data) as Live);

async function fetchSummary({ endpoint, currency }: Live) {
  try {
    // No cookies, and not even the page's address, go with the request.
    const response = await fetch(endpoint, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? readSummary(await response.json(), currency) : null;
  } catch {
    return null;
  }
}

function showTotals(panel: HTMLElement, totals: Totals, settings: FigureSettings) {
  const shown = figures(totals, settings);
  for (const element of panel.querySelectorAll<HTMLElement>('[data-figure]')) {
    const name = element.dataset['figure'] as keyof typeof shown;
    if (element instanceof HTMLProgressElement) {
      element.value = shown.bar?.value ?? 0;
      element.textContent = shown.status;
      continue;
    }
    const text = shown[name] as string | null;
    // A line that was planned for keeps its place; going above the goal adds one.
    if (name === 'difference') element.hidden = text === null && !settings.showRemaining;
    element.textContent = text ?? ' ';
  }
}

function showRecent(section: HTMLElement, recent: PublicDonation[], live: Live) {
  const list = section.querySelector('ul');
  if (!list || recent.length === 0 || live.recentCount === 0) return;
  const element = (tag: string, className: string, text?: string) => {
    const created = document.createElement(tag);
    if (className) created.className = className;
    // Names are only ever set as text.
    if (text !== undefined) created.textContent = text;
    return created;
  };
  for (const donation of recent.slice(0, live.recentCount)) {
    const item = element('li', 'donation');
    const mark = element('span', 'donation__mark', '♡');
    mark.setAttribute('aria-hidden', 'true');
    const who = element('span', 'donation__who');
    const name = live.recognition ? donation.name : null;
    who.append(element('bdi', '', name ?? figureStrings.anonymous));
    if (donation.date !== null) {
      const time = element('time', '', formatDate(donation.date, live.locale));
      time.setAttribute('datetime', donation.date);
      who.append(time);
    }
    const amount = formatMoney(donation.amountMinor, live.currency, live.locale);
    item.append(mark, who, element('span', 'donation__amount', amount));
    list.append(item);
  }
  section.hidden = false;
}

async function start(live: Live) {
  const panel = document.querySelector<HTMLElement>('[data-totals]');
  const status = panel?.querySelector('[role="status"]');
  const key = `donation-totals:${live.endpoint}`;
  const when = (at: string) =>
    new Intl.DateTimeFormat(live.locale, { dateStyle: 'long', timeStyle: 'short' }).format(
      new Date(at),
    );

  const summary = await fetchSummary(live);
  const section = document.querySelector<HTMLElement>('[data-recent]');
  if (summary && section) showRecent(section, summary.recent, live);
  if (!panel || !status || !live.totals) return;

  if (summary) {
    showTotals(panel, summary, live.totals);
    panel.dataset['state'] = 'ready';
    const delayed = summary.mayBeDelayed ? liveStrings.delayed : '';
    if (summary.updatedAt === null) status.textContent = delayed;
    else {
      const time = document.createElement('time');
      time.dateTime = summary.updatedAt;
      // The visitor's own date, as the fuller time of a stale total is.
      time.textContent = new Intl.DateTimeFormat(live.locale, { dateStyle: 'long' }).format(
        new Date(summary.updatedAt),
      );
      status.replaceChildren(liveStrings.updated, time, delayed && `. ${delayed}`);
    }
    try {
      localStorage.setItem(key, JSON.stringify(toStore(summary, new Date())));
    } catch {
      // Storage is turned off: there will be nothing to fall back on.
    }
    return;
  }

  let stored = null;
  try {
    stored = readStored(localStorage.getItem(key), live.currency);
  } catch {
    // Storage is turned off.
  }
  if (stored) showTotals(panel, stored, live.totals);
  panel.dataset['state'] = stored ? 'stale' : 'unavailable';
  status.textContent = stored ? liveStrings.stale(when(stored.at)) : liveStrings.unavailable;
}
