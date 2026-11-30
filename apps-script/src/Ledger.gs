/**
 * The rules for donation records. Nothing here uses a Google service, so it is
 * tested on its own.
 *
 * Money is held in integer minor units (cents). Days are "YYYY-MM-DD" text. The
 * owner says what they intend with "Status"; whatever might be wrong or counted
 * twice is held back and explained, and is never removed.
 */

var STATUS = {
  counted: 'Counted',
  waiting: 'Waiting',
  excluded: 'Excluded',
  included: 'In opening balance',
};
var YES = 'Yes';

/** Currencies whose smallest unit is not a hundredth. Matches the page. */
var EXPONENTS = {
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
var MAX_MINOR = 1000000000000000;
/** How far apart a hand-entered donation and its email may be dated. */
var MATCH_DAYS = 2;
/** Two GoFundMe emails this close, with one amount and name, may be one payment. */
var GOFUNDME_DAYS = 1;
var EARLIEST_LIKELY = '2000-01-01';

function exponent_(currency) {
  return Object.prototype.hasOwnProperty.call(EXPONENTS, currency) ? EXPONENTS[currency] : 2;
}

function isBlank_(value) {
  return value === null || value === undefined || String(value).trim() === '';
}

/** A cell's amount in minor units: { minor } or { problem }. */
function amountOf_(value, currency) {
  var places = exponent_(currency);
  var scale = Math.pow(10, places);
  var minor;
  if (typeof value === 'number') {
    if (!isFinite(value) || value < 0) return { problem: 'cannot be negative' };
    minor = Math.round(value * scale);
    if (Math.abs(value * scale - minor) > 0.000001) {
      return { problem: 'has more decimal places than ' + currency + ' allows' };
    }
  } else {
    var match = /^(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
    if (!match) return { problem: 'must be digits, such as 25 or 25.50' };
    var fraction = (match[2] || '').replace(/0+$/, '');
    if (fraction.length > places) {
      return { problem: 'has more decimal places than ' + currency + ' allows' };
    }
    while (fraction.length < places) fraction += '0';
    minor = Number(match[1] + fraction);
  }
  if (!(minor <= MAX_MINOR)) return { problem: 'is too large' };
  return { minor: minor };
}

/** Exact decimal text of an amount in minor units. */
function decimal_(minor, currency) {
  var places = exponent_(currency);
  if (places === 0) return String(minor);
  var digits = String(minor);
  while (digits.length <= places) digits = '0' + digits;
  return digits.slice(0, -places) + '.' + digits.slice(-places);
}

function isDay_(text) {
  var match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(text));
  if (!match) return false;
  var date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === text;
}

function dayNumber_(day) {
  return Date.parse(day + 'T00:00:00Z') / 86400000;
}

function addDays_(day, days) {
  return new Date((dayNumber_(day) + days) * 86400000).toISOString().slice(0, 10);
}

/**
 * Text from an email or a paste, made safe for a cell: no control or reordering
 * characters, and nothing a spreadsheet would run as a formula.
 */
function safeText_(value, max) {
  var text = cleanName_(isBlank_(value) ? '' : value);
  text = text.replace(/^(?:[=+\-@']|\s)+/, '');
  return text.slice(0, max || 500).trim();
}

/** The status a cell names, whatever its capitals, or null. */
function statusOf_(value) {
  var wanted = String(value || '')
    .trim()
    .toLowerCase();
  var names = Object.keys(STATUS);
  for (var index = 0; index < names.length; index += 1) {
    if (STATUS[names[index]].toLowerCase() === wanted) return STATUS[names[index]];
  }
  return null;
}

function isYes_(value) {
  return (
    value === true ||
    String(value || '')
      .trim()
      .toLowerCase() === 'yes'
  );
}

/** True for a row the owner has not started. */
function isEmptyRow_(row) {
  return ['date', 'amount', 'status', 'donorName', 'publicName', 'source', 'note', 'emailId'].every(
    function (key) {
      return isBlank_(row[key]);
    },
  );
}

// Settings ----------------------------------------------------------------------

/**
 * Checks the values of the Settings tab. `raw` holds cell values, with dates
 * already as day text. Problems stop new totals from being published.
 */
function checkSettings_(raw) {
  var problems = [];
  var notes = [];
  var currency = String(raw.currency || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    problems.push('Currency must be three letters, such as USD.');
    currency = 'USD';
  }
  function day(key, label) {
    if (isBlank_(raw[key])) return null;
    if (isDay_(raw[key])) return String(raw[key]);
    problems.push(label + ' must be a date, written as 2026-01-31.');
    return null;
  }
  function whole(key, label, least, most, fallback) {
    if (isBlank_(raw[key])) return fallback;
    var number = Number(raw[key]);
    if (Math.floor(number) === number && number >= least && number <= most) return number;
    problems.push(label + ' must be a whole number from ' + least + ' to ' + most + '.');
    return fallback;
  }

  var startAt = day('startAt', 'Count donations from');
  var openingDay = day('openingDay', 'Opening balance runs through');
  var openingMinor = 0;
  var openingAmountGiven = !isBlank_(raw.openingAmount);
  if (openingAmountGiven) {
    var amount = amountOf_(raw.openingAmount, currency);
    if (amount.problem) problems.push('Opening balance amount ' + amount.problem + '.');
    else openingMinor = amount.minor;
  }
  var openingCount = whole(
    'openingCount',
    'Opening balance number of donations',
    0,
    1000000000,
    null,
  );
  var hasOpening = openingAmountGiven || openingCount !== null || openingDay !== null;
  if (hasOpening && openingDay === null && isBlank_(raw.openingDay)) {
    problems.push('Enter the date your opening balance runs through.');
  }
  if (openingCount !== null && !openingAmountGiven) {
    notes.push('The opening balance has no amount, so it adds no money.');
  }

  var campaign = String(raw.campaign || '').trim();
  if (campaign) {
    var found = /^(?:https?:\/\/)?(?:www\.)?gofundme\.com\/f\/([A-Za-z0-9_-]+)\/?(?:\?.*)?$/i.exec(
      campaign,
    );
    campaign = found ? found[1] : campaign;
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(campaign)) {
      problems.push('GoFundMe campaign address must look like https://www.gofundme.com/f/name.');
      campaign = '';
    }
  }
  var sources = {
    paypal: isYes_(raw.importPaypal),
    cashapp: isYes_(raw.importCashapp),
    gofundme: isYes_(raw.importGofundme),
  };
  if (sources.gofundme && !campaign) {
    problems.push('Add your GoFundMe campaign address, or turn GoFundMe imports off.');
  }
  return {
    settings: {
      currency: currency,
      startAt: startAt,
      opening: hasOpening ? { day: openingDay, minor: openingMinor, count: openingCount } : null,
      sources: sources,
      campaignSlug: campaign || null,
      automatic:
        String(raw.mode || '')
          .trim()
          .toLowerCase() === 'count automatically',
      recipients: String(raw.recipients || ''),
      // Visitors are told a name or a number only when the owner says so.
      showCount: isBlank_(raw.showCount) || isYes_(raw.showCount),
      recentCount: whole('recentCount', 'Recent donations to send', 0, 20, 5),
      showNames: isYes_(raw.showNames),
    },
    problems: problems,
    notes: notes,
  };
}

// Records -----------------------------------------------------------------------

/** One row's own checks, before it is compared with others. */
function readRow_(row, settings, today) {
  var currency = settings.currency;
  var imported = !isBlank_(row.emailId);
  var status = statusOf_(row.status);
  var entry = {
    row: row,
    imported: imported,
    status: status,
    problems: [],
    warnings: [],
    minor: null,
    refunded: 0,
    day: null,
  };

  if (status === null) {
    entry.problems.push(
      isBlank_(row.status) ? 'Choose a status.' : 'Choose a status from the list.',
    );
  }
  if (isBlank_(row.amount)) {
    entry.problems.push(
      isBlank_(row.originalAmount)
        ? 'Enter the amount.'
        : 'Paid as ' + row.originalAmount + '. Enter the amount received in ' + currency + '.',
    );
  } else {
    var amount = amountOf_(row.amount, currency);
    if (amount.problem) entry.problems.push('Amount ' + amount.problem + '.');
    else if (amount.minor === 0) entry.problems.push('Amount must be more than zero.');
    else entry.minor = amount.minor;
  }
  if (!isBlank_(row.refunded)) {
    var refunded = amountOf_(row.refunded, currency);
    if (refunded.problem) entry.problems.push('Refunded ' + refunded.problem + '.');
    else if (entry.minor !== null && refunded.minor > entry.minor) {
      entry.problems.push('Refunded is more than the amount.');
    } else entry.refunded = refunded.minor;
  }
  if (!isBlank_(row.date)) {
    if (!isDay_(row.date)) entry.problems.push('Date is not a real date.');
    else {
      entry.day = String(row.date);
      if (entry.day > today) entry.warnings.push('Dated in the future. Check the date.');
      else if (entry.day < EARLIEST_LIKELY) entry.warnings.push('Dated long ago. Check the year.');
    }
  } else if (status !== STATUS.included) entry.problems.push('Enter the date.');
  if (status === STATUS.included) {
    if (settings.opening === null) {
      entry.problems.push('There is no opening balance. Add one under Settings.');
    }
    if (entry.refunded > 0) {
      entry.problems.push(
        'The opening balance holds this money. Lower the balance instead of entering a refund.',
      );
    }
  }
  return entry;
}

function sameName_(a, b) {
  return (
    String(a || '')
      .trim()
      .toLowerCase() ===
    String(b || '')
      .trim()
      .toLowerCase()
  );
}

function describe_(other) {
  return 'row ' + other.row.rowNumber;
}

/**
 * Why a row may be money already counted: a list of { key, text }. Only the row
 * added later of a pair is held, so one of them still counts.
 */
function repeatsOf_(entry, earlier, settings) {
  var found = [];
  var opening = settings.opening;
  if (opening && opening.day && entry.day !== null) {
    // An email's day may be the day after, in another time zone.
    var cutoff = entry.imported ? addDays_(opening.day, 1) : opening.day;
    if (entry.day <= cutoff) {
      found.push({
        key: 'opening',
        text: 'Dated within your opening balance, which may already include it.',
      });
    }
  }
  earlier.forEach(function (other) {
    if (other.status === STATUS.excluded || entry.minor === null || other.minor !== entry.minor) {
      return;
    }
    if (entry.day === null || other.day === null) return;
    var apart = Math.abs(dayNumber_(entry.day) - dayNumber_(other.day));
    var id = other.row.id;
    var number = !isBlank_(entry.row.transaction);
    if (number && entry.row.transaction === other.row.transaction) {
      found.push({
        key: 'number:' + id,
        text: 'Same transaction number as ' + describe_(other) + '.',
      });
    } else if (entry.imported !== other.imported) {
      if (apart <= MATCH_DAYS) {
        found.push({
          key: 'match:' + id,
          text:
            'Same amount as ' +
            describe_(other) +
            (other.imported ? ', which came by email.' : ', which was entered by hand.'),
        });
      }
    } else if (!entry.imported) {
      if (apart === 0 && sameName_(entry.row.donorName, other.row.donorName)) {
        found.push({ key: 'repeat:' + id, text: 'Same entry as ' + describe_(other) + '.' });
      }
    } else if (
      entry.row.source === 'GoFundMe' &&
      other.row.source === 'GoFundMe' &&
      apart <= GOFUNDME_DAYS &&
      sameName_(entry.row.donorName, other.row.donorName)
    ) {
      found.push({
        key: 'gofundme:' + id,
        text: 'May be the same GoFundMe donation as ' + describe_(other) + '.',
      });
    }
  });
  return found;
}

/**
 * Judges every record. `rows` are in sheet order; `now` and `newId` give a new
 * row its time and identifier.
 *
 * Returns { records, totals, recent, held, waiting, invalid }. Each record holds
 * what to write back: id, added, counted, check (text), checked and confirmed.
 */
function evaluate_(rows, settings, today, now, newId) {
  var used = {};
  var entries = rows
    .filter(function (row) {
      return !isEmptyRow_(row);
    })
    .map(function (row) {
      var copy = {};
      Object.keys(row).forEach(function (key) {
        copy[key] = row[key];
      });
      // A copied row must not share its original's identifier.
      if (isBlank_(copy.id) || used[copy.id]) {
        copy.id = newId();
        copy.added = now;
        copy.confirmed = '';
        copy.checked = '';
      }
      if (isBlank_(copy.added)) copy.added = now;
      used[copy.id] = true;
      return readRow_(copy, settings, today);
    });

  // Oldest first, so each is compared with those added before it.
  var ordered = entries.slice().sort(function (a, b) {
    var first = String(a.row.added);
    var second = String(b.row.added);
    if (first !== second) return first < second ? -1 : 1;
    return a.row.rowNumber - b.row.rowNumber;
  });

  var earlier = [];
  ordered.forEach(function (entry) {
    var valid = entry.problems.length === 0;
    var repeats =
      entry.status === STATUS.counted && valid ? repeatsOf_(entry, earlier, settings) : [];
    var checked = isYes_(entry.row.checked);
    var confirmed = String(entry.row.confirmed || '');
    if (!checked) confirmed = '';
    else if (confirmed === '') {
      // The owner has just checked it: remember what they were shown.
      confirmed = ['checked']
        .concat(
          repeats.map(function (repeat) {
            return repeat.key;
          }),
        )
        .join(' ');
    }
    var known = confirmed.split(' ');
    var unseen = repeats.filter(function (repeat) {
      return known.indexOf(repeat.key) < 0;
    });
    // Something new has come up since it was checked, so it is asked again.
    if (checked && unseen.length > 0) {
      checked = false;
      confirmed = '';
    }
    entry.held = unseen.length > 0;
    entry.checked = checked ? YES : '';
    entry.confirmed = confirmed;
    entry.counted = valid && entry.status === STATUS.counted && !entry.held;
    entry.listed = entry.counted || (valid && entry.status === STATUS.included);

    var messages = entry.problems.slice();
    if (entry.held) {
      messages = messages.concat(
        unseen.map(function (repeat) {
          return repeat.text;
        }),
      );
      messages.push(
        'If it is a separate donation, choose Yes under “Checked: not a repeat”. Otherwise change its status.',
      );
    }
    if (entry.status === STATUS.waiting) {
      messages.unshift('Waiting for you: choose Counted, Excluded or In opening balance.');
      if (!isBlank_(entry.row.importNote)) messages.push(String(entry.row.importNote));
    }
    entry.check = messages.concat(entry.warnings).join(' ');
    if (entry.status !== STATUS.excluded) earlier.push(entry);
  });

  var opening = settings.opening;
  var openingMinor = opening ? opening.minor : 0;
  var raised = openingMinor;
  var number = 0;
  entries.forEach(function (entry) {
    entry.net = entry.listed ? entry.minor - entry.refunded : 0;
    if (!entry.counted) return;
    raised += entry.net;
    if (entry.net > 0) number += 1;
  });
  var count;
  if (opening && opening.count !== null) count = opening.count + number;
  // Money of unknown number hides the count.
  else if (openingMinor > 0) count = null;
  else count = number;

  var recent = entries
    .filter(function (entry) {
      return entry.listed && entry.net > 0;
    })
    .sort(function (a, b) {
      var first = a.day || '';
      var second = b.day || '';
      if (first !== second) return first > second ? -1 : 1;
      var added = String(b.row.added).localeCompare(String(a.row.added));
      return added || a.row.rowNumber - b.row.rowNumber;
    });

  return {
    records: entries.map(function (entry) {
      return {
        rowNumber: entry.row.rowNumber,
        id: entry.row.id,
        added: entry.row.added,
        counted: entry.counted,
        listed: entry.listed,
        held: entry.held,
        status: entry.status,
        valid: entry.problems.length === 0,
        check: entry.check,
        checked: entry.checked,
        confirmed: entry.confirmed,
      };
    }),
    totals: { raisedMinor: raised, donationCount: count },
    recent: recent.map(function (entry) {
      return {
        publicName: entry.row.publicName,
        showName: entry.row.showName,
        amountMinor: entry.net,
        date: entry.day,
      };
    }),
    held: entries.filter(function (entry) {
      return entry.held;
    }).length,
    waiting: entries.filter(function (entry) {
      return entry.status === STATUS.waiting;
    }).length,
    invalid: entries.filter(function (entry) {
      return entry.problems.length > 0;
    }).length,
  };
}

/**
 * What any visitor may see, and nothing else. Every field is named here, so a
 * new column can never be published by accident.
 */
function publicTotals_(result, settings) {
  return {
    currency: settings.currency,
    raisedMinor: result.totals.raisedMinor,
    donationCount: settings.showCount ? result.totals.donationCount : null,
    recent: result.recent.slice(0, settings.recentCount).map(function (donation) {
      var name = cleanName_(donation.publicName || '');
      var shown = settings.showNames && isYes_(donation.showName) && name && name.length <= 60;
      return {
        name: shown ? name : null,
        amountMinor: donation.amountMinor,
        date: donation.date,
      };
    }),
  };
}

// Imports -----------------------------------------------------------------------

var SOURCE_NAMES = { paypal: 'PayPal', cashapp: 'Cash App', gofundme: 'GoFundMe' };

var ATTENTION_TEXT = {
  unreadable: 'The email could not be read. Add the donation by hand if it is real.',
  'unverified-sender': 'Gmail could not confirm the sender. Do not trust it without checking.',
  'unconfirmed-sender': 'Sent from an address this version does not accept yet.',
  'other-recipient': 'Addressed to someone else, or to an address not listed under Settings.',
  'unsupported-format': 'A kind of notification this version does not read.',
  'bad-amount': 'The amount could not be understood.',
  'conflicting-duplicate': 'Same transaction number as a record, with another amount.',
};

/**
 * What to do with one email that was read. `known` holds what has been handled:
 * known.numbers maps "source number" to { amount, currency }.
 * Returns { outcome, reason } and, for a new donation, `donation`.
 */
function decideImport_(source, item, settings, day, known) {
  if (item.kind === 'attention') return { outcome: 'attention', reason: item.reason };
  if (settings.startAt !== null && day < settings.startAt) {
    return { outcome: 'ignored', reason: 'before-start' };
  }
  if (source === 'gofundme' && item.campaignSlug !== settings.campaignSlug) {
    return { outcome: 'ignored', reason: 'other-campaign' };
  }
  var currency = String(item.currency || '');
  var amount = /^[A-Z]{3}$/.test(currency) ? amountOf_(item.amount, currency) : { problem: 'x' };
  if (amount.problem || amount.minor === 0) {
    return { outcome: 'attention', reason: 'bad-amount' };
  }
  var number = item.externalId ? safeText_(item.externalId, 70) : '';
  if (number) {
    var before = known.numbers[source + ' ' + number];
    if (before) {
      // The owner may have corrected the amount, so a difference is only reported.
      return before.amount === amount.minor && before.currency === currency
        ? { outcome: 'duplicate' }
        : { outcome: 'attention', reason: 'conflicting-duplicate' };
    }
  }
  var foreign = currency !== settings.currency;
  var status = STATUS.counted;
  var note = '';
  if (foreign) {
    status = STATUS.waiting;
    note = 'Paid in ' + currency + '. Enter the amount you received in ' + settings.currency + '.';
  } else if (!settings.automatic) {
    status = STATUS.waiting;
  } else if (source === 'cashapp' && item.saysDonation !== true) {
    // Cash App reports personal payments the same way as donations.
    status = STATUS.waiting;
    note = 'Its note does not say “donation”, so it may be a personal payment.';
  }
  return {
    outcome: 'added',
    donation: {
      day: day,
      amount: foreign ? null : amount.minor,
      original: foreign ? decimal_(amount.minor, currency) + ' ' + currency : '',
      paid: { amount: amount.minor, currency: currency },
      status: status,
      importNote: note,
      donorName: safeText_(item.donorName, 120),
      requestedName: safeText_(item.requestedName, 60),
      source: SOURCE_NAMES[source],
      transaction: number,
    },
  };
}

// Bringing in earlier records ---------------------------------------------------

/**
 * Reads the block the setup page copies. Returns { records, opening, expected,
 * names } or { problem }.
 */
function readTransfer_(text, settings) {
  var data;
  try {
    data = JSON.parse(String(text).trim());
  } catch (error) {
    return { problem: 'The pasted text is not complete. Copy it again from the setup page.' };
  }
  if (!data || data.kind !== 'donation-page-transfer' || data.version !== 1) {
    return { problem: 'This is not text copied by the setup page’s “Copy donation records”.' };
  }
  if (data.currency !== settings.currency) {
    return {
      problem:
        'The records are in ' + data.currency + ' but Settings says ' + settings.currency + '.',
    };
  }
  var opening = null;
  var given = data.openingBalance;
  if (given) {
    var balance = isBlank_(given.amount) ? { minor: null } : amountOf_(given.amount, data.currency);
    var count = isBlank_(given.count) ? null : Number(given.count);
    if (!isDay_(given.date) || balance.problem || (count !== null && !(count >= 0))) {
      return { problem: 'The opening balance in the pasted text is not valid.' };
    }
    opening = { day: given.date, minor: balance.minor, count: count };
  }
  var records = [];
  var list = Array.isArray(data.records) ? data.records : [];
  for (var index = 0; index < list.length; index += 1) {
    var record = list[index];
    var amount = amountOf_(record.amount, data.currency);
    var included = record.inOpeningBalance === true;
    var day = isBlank_(record.date) ? null : record.date;
    if (
      amount.problem ||
      amount.minor === 0 ||
      (day !== null && !isDay_(day)) ||
      (day === null && !included) ||
      (included && opening === null)
    ) {
      return { problem: 'Donation ' + (index + 1) + ' in the pasted text is not valid.' };
    }
    records.push({
      minor: amount.minor,
      day: day,
      included: included,
      name: safeText_(record.name, 60),
    });
  }
  if (records.length === 0 && opening === null) {
    return { problem: 'There are no records in the pasted text.' };
  }
  var expected = data.expected || {};
  var raised = amountOf_(expected.raised, data.currency);
  if (raised.problem) return { problem: 'The pasted text has no total to check against.' };
  return {
    opening: opening,
    records: records,
    showNames: data.showNames === true,
    expected: {
      raisedMinor: raised.minor,
      donationCount: isBlank_(expected.count) ? null : Number(expected.count),
    },
  };
}
