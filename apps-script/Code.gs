/**
 * Donation tracking for the donation page, version 1.
 *
 * Paste this whole file into the Apps Script editor of an empty Google Sheet,
 * together with appsscript.json. Instructions: docs/tracked-setup.md.
 *
 * Built from apps-script/src/ by "npm run build:script". Do not edit it here.
 */

// ===== Parsers ===============================================================

/**
 * Reads donation notification emails. Nothing here uses a Google service, so
 * the same code is tested on its own (tests/unit/apps-script-parsers.test.ts).
 *
 * A message is { id, receivedAt, headers: [{ name, value }], html, plain }.
 * parseMessage_() returns a donation, a reason the owner should look, or null for
 * an email that is not a donation notification. Email text is never returned.
 *
 * Every check fails closed: anything unexpected is reported, never guessed.
 * Only the English-language notifications described in the documentation are read.
 */

var PARSER_VERSION = '1.0';

/** Who may send each kind of notification, and which domains must vouch for it. */
var PROVIDERS = {
  paypal: {
    senders: ['service@paypal.com'],
    dkim: 'paypal.com',
    dmarc: 'paypal.com',
    query: 'from:service@paypal.com subject:"Notification of Donation Received"',
  },
  cashapp: {
    senders: ['cash@square.com'],
    dkim: 'square.com',
    dmarc: 'square.com',
    query:
      'from:(cash@square.com OR cash.app) subject:("Payment received" OR "paid you" OR "sent you")',
  },
  gofundme: {
    senders: ['support@messages.gofundme.com'],
    dkim: 'messages.gofundme.com',
    dmarc: 'gofundme.com',
    query: 'from:support@messages.gofundme.com subject:donated',
  },
};

/** Cash App has announced this domain, but no email from it has been checked yet. */
var UNCONFIRMED_CASHAPP = /@(?:[a-z0-9-]+\.)*cash\.app$/;

/** The only server whose authentication results are believed: Gmail's own. */
var MAIL_SERVER = 'mx.google.com';

var DOLLAR_CURRENCIES = ['USD', 'CAD', 'AUD', 'NZD', 'HKD', 'SGD', 'MXN'];

function attention_(message, reason) {
  return {
    kind: 'attention',
    messageId: message.id,
    receivedAt: message.receivedAt,
    reason: reason,
  };
}

// Headers ---------------------------------------------------------------------

function headerValues_(headers, name) {
  var wanted = name.toLowerCase();
  return headers
    .filter(function (header) {
      return header.name.toLowerCase() === wanted;
    })
    .map(function (header) {
      return header.value;
    });
}

function base64Bytes_(text) {
  var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var bytes = [];
  var buffer = 0;
  var bits = 0;
  for (var index = 0; index < text.length; index += 1) {
    var value = alphabet.indexOf(text.charAt(index));
    if (value < 0) continue;
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

/** Decodes the "=?utf-8?...?=" form some headers use for non-English text. */
function decodeWords_(value) {
  return value
    .replace(/(\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?]+)\?([bqBQ])\?([^?]*)\?=/g, function (whole, charset, kind, text) {
      var bytes;
      if (kind.toLowerCase() === 'b') {
        bytes = base64Bytes_(text);
      } else {
        bytes = [];
        var plain = text.replace(/_/g, ' ');
        for (var index = 0; index < plain.length; index += 1) {
          var hex = plain.substr(index + 1, 2);
          if (plain.charAt(index) === '=' && /^[0-9A-Fa-f]{2}$/.test(hex)) {
            bytes.push(parseInt(hex, 16));
            index += 2;
          } else {
            bytes.push(plain.charCodeAt(index));
          }
        }
      }
      var name = charset.toLowerCase();
      if (name === 'iso-8859-1' || name === 'us-ascii')
        return String.fromCharCode.apply(null, bytes);
      if (name !== 'utf-8') return whole;
      try {
        return decodeURIComponent(
          bytes
            .map(function (byte) {
              return '%' + (byte < 16 ? '0' : '') + byte.toString(16);
            })
            .join(''),
        );
      } catch (error) {
        return whole;
      }
    });
}

/** The one address in a From or To header, or null if there is not exactly one. */
function addressOf_(value) {
  // A display name can hold anything, including another address, when quoted.
  var bare = value.replace(/"(?:\\.|[^"\\])*"/g, ' ');
  var angled = bare.match(/<[^<>]*>/g);
  var address;
  if (angled) {
    if (angled.length !== 1 || !/>\s*$/.test(bare)) return null;
    address = angled[0].slice(1, -1);
  } else {
    address = bare;
  }
  address = address.trim().toLowerCase();
  return /^[^\s@,;<>()"]+@[a-z0-9.-]+$/.test(address) ? address : null;
}

/**
 * True when Gmail's own result, the first one in the message, shows that DKIM
 * and DMARC passed for the expected domains. Results further down could have
 * been written by the sender and are ignored.
 */
function isAuthentic_(headers, provider) {
  var names = headers.map(function (header) {
    return header.name.toLowerCase();
  });
  var result = names.indexOf('authentication-results');
  var signature = names.indexOf('dkim-signature');
  // Gmail adds its result above everything the sender wrote.
  if (result < 0 || result > names.indexOf('from')) return false;
  if (signature >= 0 && result > signature) return false;

  var text = headers[result].value.replace(/"(?:\\.|[^"\\])*"/g, 'quoted');
  var shorter;
  do {
    shorter = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  } while (text !== shorter);
  if (/["()]/.test(text)) return false;

  var clauses = text.split(';').map(function (clause) {
    return clause.trim().split(/\s+/);
  });
  if (clauses[0][0] !== MAIL_SERVER) return false;

  var dkim = false;
  var dmarc = [];
  clauses.slice(1).forEach(function (words) {
    var values = {};
    words.slice(1).forEach(function (word) {
      var at = word.indexOf('=');
      if (at > 0) values[word.slice(0, at)] = word.slice(at + 1).toLowerCase();
    });
    if (words[0] === 'dkim=pass') {
      var signer =
        values['header.d'] ||
        String(values['header.i'] || '')
          .split('@')
          .pop();
      if (signer === provider.dkim) dkim = true;
    }
    if (/^dmarc=/.test(words[0])) {
      dmarc.push(words[0] === 'dmarc=pass' && values['header.from'] === provider.dmarc);
    }
  });
  return dkim && dmarc.length === 1 && dmarc[0];
}

// Body ------------------------------------------------------------------------

var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '‌', zwj: '‍' };

function decodeEntities_(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (whole, name) {
    if (name.charAt(0) === '#') {
      var hex = name.charAt(1).toLowerCase() === 'x';
      var code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    var known = ENTITIES[name.toLowerCase()];
    return known === undefined ? whole : known;
  });
}

/** Collapses spacing and removes invisible filler that email templates add. */
function tidy_(text) {
  return text
    .replace(/[\u00ad\u034f\u200b\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function withoutHidden_(html) {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '');
}

/**
 * The visible text of an HTML email as lines, each knowing its table cell, so a
 * label and its value can be told apart.
 */
function htmlLines_(html) {
  var tokens = withoutHidden_(html).match(/<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+|</g) || [];
  var lines = [];
  var cell = 0;
  var pending = '';
  function flush() {
    var text = tidy_(decodeEntities_(pending));
    if (text) lines.push({ text: text, cell: cell });
    pending = '';
  }
  tokens.forEach(function (token) {
    var tag = /^<\/?\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(token);
    if (!tag) {
      // Text, or a comparison sign that opens no tag.
      if (token.charAt(0) !== '<' || token === '<') pending += token;
      return;
    }
    var name = tag[1].toLowerCase();
    if (/^(td|th|tr|table)$/.test(name)) {
      flush();
      cell += 1;
    } else if (/^(br|p|div|li|ul|ol|h[1-6])$/.test(name)) {
      flush();
    }
  });
  flush();
  return lines;
}

/** Positions of the lines that are exactly this text. */
function positions_(lines, text) {
  var found = [];
  lines.forEach(function (line, index) {
    if (line.text === text) found.push(index);
  });
  return found;
}

/** The text after a label that appears exactly once, or null. */
function after_(lines, label) {
  var found = positions_(lines, label);
  if (found.length !== 1) return null;
  var next = lines[found[0] + 1];
  return next ? next.text : null;
}

/** The only match among all lines, or null if there is none or more than one. */
function only_(lines, pattern) {
  var found = [];
  lines.forEach(function (line, index) {
    var match = pattern.exec(line.text);
    if (match) found.push({ match: match, index: index });
  });
  return found.length === 1 ? found[0] : null;
}

// Names -----------------------------------------------------------------------

/** Removes control characters and characters that can reorder or hide text. */
function cleanName_(value) {
  return String(value)
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function donorName_(value) {
  var name = cleanName_(value).slice(0, 120).trim();
  return name || undefined;
}

/**
 * The name a donor asks to be shown, only when their message begins "Display my
 * name publicly as". Anything long, or holding a link or address, is ignored,
 * which leaves the donor anonymous.
 */
function requestedName_(text) {
  var match = /^display my name publicly as\b[\s:\u2013\u2014-]*(.*)$/i.exec(tidy_(text));
  if (!match) return undefined;
  var name = cleanName_(match[1])
    .replace(/^["'\u201c\u2018]+/, '')
    .replace(/["'\u201d\u2019.,;:!]+$/, '')
    .trim();
  if (!name || name.length > 60 || !/[\p{L}\p{N}]/u.test(name)) return undefined;
  if (
    /:\/\/|www\.|@|[a-z0-9-]\.(?:com|net|org|info|biz|io|co|me|ly|app|dev|xyz|uk|us)\b/i.test(name)
  ) {
    return undefined;
  }
  return name;
}

function withNames_(donation, donor, requested) {
  var name = donorName_(donor);
  if (name !== undefined) donation.donorName = name;
  if (requested !== undefined) donation.requestedName = requested;
  return donation;
}

// PayPal ----------------------------------------------------------------------

/** "$1,234.50 USD" as { amount: "1234.50", currency: "USD" }. */
function paypalMoney_(text) {
  var match =
    /^[^\d]{0,5}((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,3})?)(?:\s*[^\dA-Z\s]{1,3})?\s+([A-Z]{3})$/.exec(
      text || '',
    );
  return match ? { amount: match[1].replace(/,/g, ''), currency: match[2] } : null;
}

function readPayPal_(message) {
  var lines = htmlLines_(message.html || '');
  // The donor writes the message, so every other field is read from above it.
  var messageAt = positions_(lines, 'Message:')[0];
  var fields = messageAt === undefined ? lines : lines.slice(0, messageAt);
  if (positions_(fields, 'Donation Received').length !== 1) return null;

  var total = paypalMoney_(after_(fields, 'Total amount:'));
  var number = after_(fields, 'Confirmation number:');
  var sentence = only_(
    fields,
    /^This email confirms that you have received a donation of (.+?) from (.*) \([^()\s]+@[^()\s]+\)\.$/,
  );
  if (!total || !sentence || !/^[A-Z0-9]{8,32}$/.test(number || '')) return null;
  var said = paypalMoney_(sentence.match[1]);
  if (!said || said.amount !== total.amount || said.currency !== total.currency) return null;

  var note = messageAt === undefined ? undefined : lines[messageAt + 1];
  return withNames_(
    {
      kind: 'donation',
      messageId: message.id,
      receivedAt: message.receivedAt,
      externalId: number,
      amount: total.amount,
      currency: total.currency,
    },
    sentence.match[2],
    note ? requestedName_(note.text) : undefined,
  );
}

// Cash App --------------------------------------------------------------------

function plainAmount_(text) {
  return Number(text.replace(/,/g, ''));
}

function readCashApp_(message) {
  var lines = htmlLines_(message.html || '');
  var received = only_(lines, /^\+\s?\$((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d\d)?)$/);
  var complete = positions_(lines, 'Complete');
  var number = /^#?([A-Z0-9]+(?:-[A-Z0-9]+)*)$/.exec(after_(lines, 'Transaction number') || '');
  var sender = only_(lines, /^Sender: (.+)$/);
  if (!received || !number || !sender) return null;
  if (number[1].length < 4 || number[1].length > 32) return null;
  if (complete.length !== 1 || after_(lines, 'Complete') !== 'Payment received') return null;

  // The same amount is stated in other places; they must all agree.
  var amount = received.match[1].replace(/,/g, '');
  var statements = lines.map(function (line) {
    return / paid you \$([\d,]+(?:\.\d\d)?)\.?$/.exec(line.text);
  });
  statements.push(/You were sent \$([\d,]+(?:\.\d\d)?) by /.exec(message.plain || ''));
  var disagrees = statements.some(function (match) {
    return match && plainAmount_(match[1]) !== Number(amount);
  });
  if (disagrees) return null;

  // The note, if any, is the cell just above the amount and starts with "For".
  var note = '';
  var above = lines[received.index - 1];
  if (above) {
    var cell = lines
      .slice(0, received.index)
      .filter(function (line) {
        return line.cell === above.cell;
      })
      .map(function (line) {
        return line.text;
      })
      .join(' ');
    if (cell.indexOf('For ') === 0) note = cell.slice(4);
  }
  var word = /(?<![\p{L}\p{N}_])(?:donation|donate)(?![\p{L}\p{N}_])/iu;
  var request = note.replace(/^(?:donation|donate)(?![\p{L}\p{N}_])[\p{P}\p{Z}\s]*/iu, '');

  return withNames_(
    {
      kind: 'donation',
      messageId: message.id,
      receivedAt: message.receivedAt,
      externalId: '#' + number[1],
      amount: amount,
      currency: 'USD',
      saysDonation: word.test(note),
    },
    sender.match[1],
    requestedName_(request),
  );
}

// GoFundMe --------------------------------------------------------------------

var GOFUNDME_SUBJECT = /^(.+) donated ([^\d\s]{1,3})((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/;

/** The currency a symbol stands for, preferring your own. */
function currencyForSymbol_(symbol, configured) {
  if (symbol === '$') return DOLLAR_CURRENCIES.indexOf(configured) >= 0 ? configured : 'USD';
  var known = { '£': 'GBP', '€': 'EUR', CA$: 'CAD', A$: 'AUD' };
  return known[symbol] || null;
}

/** The campaign named by the visible text of "Your GoFundMe link is" links. */
function campaignSlug_(html) {
  var pattern = /Your GoFundMe link is(?:\s|&nbsp;|<(?!a\b)[^>]*>)*<a\b[^>]*>([\s\S]*?)<\/a>/gi;
  var visible = withoutHidden_(html);
  var slugs = [];
  var match;
  while ((match = pattern.exec(visible)) !== null) {
    var shown = tidy_(decodeEntities_(match[1].replace(/<[^>]*>/g, '')));
    var found = /^(?:https?:\/\/)?(?:www\.)?gofundme\.com\/f\/([A-Za-z0-9_-]{1,200})\/?$/.exec(
      shown,
    );
    if (!found) return null;
    if (slugs.indexOf(found[1]) < 0) slugs.push(found[1]);
  }
  return slugs.length === 1 ? slugs[0] : null;
}

function readGoFundMe_(message, subject, context) {
  var stated = GOFUNDME_SUBJECT.exec(subject);
  var money = stated[2] + stated[3];
  var lines = htmlLines_(message.html || '');
  var heading = only_(lines, /^(\S+) donation received$/);
  var sentence = only_(lines, / donated ([^\d\s]{1,3}[\d,]+(?:\.\d{1,2})?) to /);
  var slug = campaignSlug_(message.html || '');
  if (!heading || !sentence || !slug) return null;
  if (heading.match[1] !== money || sentence.match[1] !== money) return null;
  var currency = currencyForSymbol_(stated[2], context.currency);
  if (!currency) return null;

  var donation = {
    kind: 'donation',
    messageId: message.id,
    receivedAt: message.receivedAt,
    amount: stated[3].replace(/,/g, ''),
    currency: currency,
    campaignSlug: slug,
  };
  // Other campaigns are ignored, so their donors' names are not kept.
  return slug === context.campaignSlug ? withNames_(donation, stated[1]) : donation;
}

// -----------------------------------------------------------------------------

/**
 * @param source "paypal", "cashapp" or "gofundme"
 * @param context { currency, campaignSlug, recipients: lower-case addresses }
 */
function parseMessage_(source, message, context) {
  var provider = PROVIDERS[source];
  var from = headerValues_(message.headers, 'From');
  var sender = from.length === 1 ? addressOf_(from[0]) : null;
  var subjects = headerValues_(message.headers, 'Subject');
  var subject = subjects.length === 1 ? tidy_(decodeWords_(subjects[0])) : '';

  if (sender === null) return attention_(message, 'unverified-sender');
  var unconfirmed = source === 'cashapp' && UNCONFIRMED_CASHAPP.test(sender);
  // Anyone else is not this provider, so the email is none of our business.
  if (!unconfirmed && provider.senders.indexOf(sender) < 0) return null;

  if (source === 'paypal') {
    if (subject !== 'Notification of Donation Received') return null;
  } else if (source === 'cashapp') {
    if (!/payment received|paid you|sent you/i.test(subject)) return null;
  } else if (!/\bdonated\b/i.test(subject)) {
    return null;
  }

  if (unconfirmed) return attention_(message, 'unconfirmed-sender');
  if (!isAuthentic_(message.headers, provider)) return attention_(message, 'unverified-sender');

  // A genuine notification sent to someone else can be passed on unaltered.
  var to = headerValues_(message.headers, 'To');
  var recipient = to.length === 1 ? addressOf_(to[0]) : null;
  if (context.recipients.indexOf(recipient) < 0) return attention_(message, 'other-recipient');

  if (source === 'cashapp' && subject !== 'Payment received') {
    return attention_(message, 'unsupported-format');
  }
  if (source === 'gofundme' && !GOFUNDME_SUBJECT.test(subject)) {
    return attention_(message, 'unsupported-format');
  }

  var donation =
    source === 'paypal'
      ? readPayPal_(message)
      : source === 'cashapp'
        ? readCashApp_(message)
        : readGoFundMe_(message, subject, context);
  return donation || attention_(message, 'unreadable');
}

// ===== Ledger ================================================================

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

// ===== Sheet =================================================================

/**
 * The spreadsheet: its tabs, their layout, and reading and writing them. Columns
 * and settings are found by their titles, so they can be moved.
 */

var TABS = {
  status: 'Status',
  donations: 'Donations',
  settings: 'Settings',
  attention: 'Needs attention',
  transfer: 'Transfer',
  log: 'Log',
};

/** `edit` marks the columns that are yours; the rest are written by the script. */
var COLUMNS = [
  {
    key: 'date',
    title: 'Date',
    edit: true,
    width: 100,
    kind: 'date',
    help: 'The day the money was received.',
  },
  {
    key: 'amount',
    title: 'Amount',
    edit: true,
    width: 100,
    kind: 'money',
    help: 'What you received, in your currency.',
  },
  {
    key: 'status',
    title: 'Status',
    edit: true,
    width: 150,
    list: ['Counted', 'Waiting', 'Excluded', 'In opening balance'],
    help: 'Counted: added to your total. Waiting: not yet. Excluded: left out. In opening balance: listed, but already part of that balance.',
  },
  {
    key: 'inTotals',
    title: 'In your totals',
    width: 100,
    help: 'Whether this row is added to your total now.',
  },
  {
    key: 'check',
    title: 'What to check',
    width: 380,
    wrap: true,
    help: 'Why a row is not counted, or what to look at.',
  },
  {
    key: 'checked',
    title: 'Checked: not a repeat',
    edit: true,
    width: 110,
    list: ['Yes'],
    help: 'Choose Yes when you have made sure a flagged donation is not counted elsewhere.',
  },
  {
    key: 'refunded',
    title: 'Refunded',
    edit: true,
    width: 90,
    kind: 'money',
    help: 'Money you returned from this donation.',
  },
  {
    key: 'publicName',
    title: 'Public name',
    edit: true,
    width: 150,
    kind: 'text',
    help: 'The name to show, only if the donor asked to be named.',
  },
  {
    key: 'showName',
    title: 'Show name',
    edit: true,
    width: 90,
    list: ['Yes'],
    help: 'Choose Yes to show the public name. Clear it to make the donation anonymous again.',
  },
  {
    key: 'donorName',
    title: 'Donor name (private)',
    edit: true,
    width: 150,
    kind: 'text',
    help: 'Never sent to your page.',
  },
  {
    key: 'source',
    title: 'Source',
    edit: true,
    width: 110,
    openList: true,
    list: ['PayPal', 'Cash App', 'GoFundMe', 'Cash', 'Check', 'Bank transfer', 'Other'],
    help: 'Never sent to your page.',
  },
  {
    key: 'basis',
    title: 'Basis',
    edit: true,
    width: 100,
    list: ['Reported', 'Reconciled', 'Manual'],
    help: 'Reported: from an email. Reconciled: you checked it in your account. Manual: you entered it.',
  },
  {
    key: 'note',
    title: 'Private note',
    edit: true,
    width: 180,
    kind: 'text',
    help: 'Never sent to your page.',
  },
  {
    key: 'requestedName',
    title: 'Name requested',
    width: 150,
    kind: 'text',
    help: 'A name the payment note asked to be shown. Copy it to Public name if you agree.',
  },
  { key: 'importNote', title: 'Import note', width: 220, wrap: true, kind: 'text' },
  {
    key: 'originalAmount',
    title: 'Original amount',
    width: 110,
    kind: 'text',
    help: 'Shown for a payment in another currency.',
  },
  { key: 'transaction', title: 'Transaction number', width: 160, kind: 'text' },
  { key: 'emailId', title: 'Email ID', width: 140, kind: 'text' },
  { key: 'added', title: 'Added', width: 170, kind: 'text' },
  { key: 'id', title: 'Record ID', width: 120, kind: 'text' },
  { key: 'confirmed', title: 'Checked against', width: 120, kind: 'text' },
];

var SETTINGS = [
  {
    key: 'currency',
    title: 'Currency',
    value: 'USD',
    help: 'Three letters. Use the same one as your page.',
  },
  {
    key: 'openingDay',
    title: 'Opening balance runs through',
    date: true,
    help: 'Optional. The last day covered by money you received before listing donations here.',
  },
  { key: 'openingAmount', title: 'Opening balance amount', help: 'The total up to that day.' },
  {
    key: 'openingCount',
    title: 'Opening balance number of donations',
    help: 'Leave empty if you do not know it. Your page then shows no number.',
  },
  {
    key: 'startAt',
    title: 'Count donations from',
    date: true,
    help: 'Emails before this day are not imported. Use your opening balance date or earlier.',
  },
  { key: 'importPaypal', title: 'Import PayPal emails', value: 'No', list: ['Yes', 'No'] },
  { key: 'importCashapp', title: 'Import Cash App emails', value: 'No', list: ['Yes', 'No'] },
  { key: 'importGofundme', title: 'Import GoFundMe emails', value: 'No', list: ['Yes', 'No'] },
  {
    key: 'campaign',
    title: 'GoFundMe campaign address',
    help: 'Needed for GoFundMe. It is never shown on your page.',
  },
  {
    key: 'mode',
    title: 'New imports',
    value: 'Wait for my review',
    list: ['Wait for my review', 'Count automatically'],
    help: 'Automatic counting still holds anything that may be a repeat.',
  },
  {
    key: 'recipients',
    title: 'Other addresses of yours that receive notifications',
    help: 'Separate with commas. This Gmail address is always included.',
  },
  {
    key: 'showCount',
    title: 'Send the number of donations to your page',
    value: 'Yes',
    list: ['Yes', 'No'],
  },
  {
    key: 'recentCount',
    title: 'Recent donations to send to your page',
    value: 5,
    help: 'From 0 to 20.',
  },
  {
    key: 'showNames',
    title: 'Send donor names to your page',
    value: 'No',
    list: ['Yes', 'No'],
    help: 'Even with Yes, a name is sent only when its row says Show name: Yes.',
  },
];

var ATTENTION_COLUMNS = ['Email date', 'Source', 'Problem', 'Done', 'Email ID'];
var LOG_COLUMNS = [
  'Source',
  'Email ID',
  'Transaction number',
  'Amount',
  'Currency',
  'Outcome',
  'When',
];
var PROTECTION = 'Written by the donation script';
var HEADER_COLOR = '#d9ead3';
var SYSTEM_COLOR = '#efefef';

function timeZone_(book) {
  return book.getSpreadsheetTimeZone();
}

function isDate_(value) {
  return Object.prototype.toString.call(value) === '[object Date]';
}

/** A cell as day text, or as typed when it is not a date. */
function dayText_(value, zone) {
  if (isDate_(value)) return Utilities.formatDate(value, zone, 'yyyy-MM-dd');
  return isBlank_(value) ? '' : String(value).trim();
}

/** The column number, from 1, of each title in the first row. */
function headerMap_(sheet) {
  var last = Math.max(sheet.getLastColumn(), 1);
  var titles = sheet.getRange(1, 1, 1, last).getValues()[0];
  var map = {};
  titles.forEach(function (title, index) {
    if (!isBlank_(title)) map[String(title).trim()] = index + 1;
  });
  return map;
}

function requiredSheet_(book, name) {
  var sheet = book.getSheetByName(name);
  if (!sheet) {
    throw new Error('The “' + name + '” tab is missing. Choose Donation page, Set up or repair.');
  }
  return sheet;
}

// Setting up ------------------------------------------------------------------

function sheetNamed_(book, name) {
  return book.getSheetByName(name) || book.insertSheet(name);
}

/** Adds the titles that are missing, after any that are there. */
function ensureHeaders_(sheet, titles) {
  var map = headerMap_(sheet);
  var next = Object.keys(map).length === 0 ? 1 : sheet.getLastColumn() + 1;
  titles.forEach(function (title) {
    if (map[title]) return;
    if (next > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
    sheet.getRange(1, next).setValue(title);
    next += 1;
  });
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight('bold');
}

function moneyFormat_(currency) {
  var places = exponent_(currency);
  var digits = places === 0 ? '#,##0' : '#,##0.' + new Array(places + 1).join('0');
  return currency === 'USD' ? '"$"' + digits : digits;
}

function listRule_(values, strict) {
  return SpreadsheetApp.newDataValidation()
    .requireValueInList(values, true)
    .setAllowInvalid(!strict)
    .build();
}

function protect_(range) {
  range.protect().setDescription(PROTECTION).setWarningOnly(true);
}

function removeProtections_(sheet) {
  sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (protection) {
    if (protection.getDescription() === PROTECTION) protection.remove();
  });
  sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (protection) {
    if (protection.getDescription() === PROTECTION) protection.remove();
  });
}

/** Layout only: cell values below the titles are never changed. */
function formatDonations_(sheet, currency) {
  var map = headerMap_(sheet);
  var rows = sheet.getMaxRows() - 1;
  removeProtections_(sheet);
  COLUMNS.forEach(function (column) {
    var at = map[column.title];
    var header = sheet.getRange(1, at);
    var cells = sheet.getRange(2, at, rows, 1);
    header.setBackground(column.edit ? HEADER_COLOR : SYSTEM_COLOR);
    header.setNote(
      (column.edit ? 'You can change this column. ' : 'Written by the script. ') +
        (column.help || ''),
    );
    sheet.setColumnWidth(at, column.width);
    if (column.kind === 'date') {
      cells.setNumberFormat('yyyy-mm-dd');
      cells.setDataValidation(
        SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build(),
      );
    } else if (column.kind === 'money') {
      cells.setNumberFormat(moneyFormat_(currency));
      cells.setDataValidation(
        SpreadsheetApp.newDataValidation()
          .requireNumberGreaterThanOrEqualTo(0)
          .setAllowInvalid(false)
          .build(),
      );
    } else if (column.kind === 'text') {
      // Keeps long numbers and identifiers exactly as written.
      cells.setNumberFormat('@');
    }
    if (column.list) cells.setDataValidation(listRule_(column.list, !column.openList));
    if (column.wrap) cells.setWrap(true);
    if (!column.edit) {
      cells.setBackground(SYSTEM_COLOR);
      protect_(cells);
    }
  });
  sheet.setFrozenColumns(2);
  if (!sheet.getFilter()) {
    sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getLastColumn()).createFilter();
  }
}

/** Adds missing settings with their defaults, and keeps every value already there. */
function setUpSettings_(sheet) {
  ensureHeaders_(sheet, ['Setting', 'Your value', 'What it means']);
  var present = {};
  sheet
    .getDataRange()
    .getValues()
    .forEach(function (row) {
      present[String(row[0]).trim()] = true;
    });
  SETTINGS.forEach(function (setting) {
    if (present[setting.title]) return;
    sheet.appendRow([
      setting.title,
      setting.value === undefined ? '' : setting.value,
      setting.help || '',
    ]);
  });
  removeProtections_(sheet);
  var titles = sheet.getDataRange().getValues();
  titles.forEach(function (row, index) {
    SETTINGS.forEach(function (setting) {
      if (String(row[0]).trim() !== setting.title) return;
      var cell = sheet.getRange(index + 1, 2);
      cell.setBackground(null);
      if (setting.date) cell.setNumberFormat('yyyy-mm-dd');
      if (setting.list) cell.setDataValidation(listRule_(setting.list, true));
    });
  });
  protect_(sheet.getRange(1, 1, sheet.getMaxRows(), 1));
  sheet.setColumnWidth(1, 330);
  sheet.setColumnWidth(2, 220);
  sheet.setColumnWidth(3, 520);
  sheet.getRange(1, 3, sheet.getMaxRows(), 1).setWrap(true);
}

function setUpSheets_(book) {
  var status = sheetNamed_(book, TABS.status);
  var donations = sheetNamed_(book, TABS.donations);
  var settings = sheetNamed_(book, TABS.settings);
  var attention = sheetNamed_(book, TABS.attention);
  var transfer = sheetNamed_(book, TABS.transfer);
  var log = sheetNamed_(book, TABS.log);

  setUpSettings_(settings);
  var currency = checkSettings_(readSettings_(book)).settings.currency;
  ensureHeaders_(
    donations,
    COLUMNS.map(function (column) {
      return column.title;
    }),
  );
  formatDonations_(donations, currency);

  ensureHeaders_(attention, ATTENTION_COLUMNS);
  var attentionMap = headerMap_(attention);
  attention
    .getRange(2, attentionMap.Done, attention.getMaxRows() - 1, 1)
    .setDataValidation(listRule_(['Yes'], true));
  attention
    .getRange(2, attentionMap['Email ID'], attention.getMaxRows() - 1, 1)
    .setNumberFormat('@');
  attention.setColumnWidth(attentionMap.Problem, 480);

  ensureHeaders_(log, LOG_COLUMNS);
  log.getRange(2, 1, log.getMaxRows() - 1, 3).setNumberFormat('@');
  removeProtections_(log);
  log.protect().setDescription(PROTECTION).setWarningOnly(true);
  log.hideSheet();

  if (isBlank_(transfer.getRange(1, 1).getValue())) {
    transfer
      .getRange(1, 1)
      .setValue(
        'To bring in earlier records: in the setup page choose “Copy donation records”, click cell A3 below, paste, then choose Donation page, Bring in earlier records.',
      );
  }
  removeProtections_(status);
  status.protect().setDescription(PROTECTION).setWarningOnly(true);
  status.setColumnWidth(1, 300);
  status.setColumnWidth(2, 520);
}

// Reading ---------------------------------------------------------------------

/** The Settings tab as cell values, with dates as day text. */
function readSettings_(book) {
  var sheet = requiredSheet_(book, TABS.settings);
  var zone = timeZone_(book);
  var values = sheet.getDataRange().getValues();
  var raw = {};
  SETTINGS.forEach(function (setting) {
    values.forEach(function (row) {
      if (String(row[0]).trim() !== setting.title) return;
      raw[setting.key] = setting.date ? dayText_(row[1], zone) : row[1];
    });
  });
  return raw;
}

/** Every row below the titles, as the engine reads it. */
function readDonations_(book) {
  var sheet = requiredSheet_(book, TABS.donations);
  var map = headerMap_(sheet);
  var zone = timeZone_(book);
  var missing = COLUMNS.filter(function (column) {
    return !map[column.title];
  });
  if (missing.length > 0) {
    throw new Error(
      'The Donations tab is missing the column “' +
        missing[0].title +
        '”. Choose Donation page, Set up or repair.',
    );
  }
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  return values.map(function (cells, index) {
    var row = { rowNumber: index + 2 };
    COLUMNS.forEach(function (column) {
      var value = cells[map[column.title] - 1];
      if (column.key === 'date') row.date = dayText_(value, zone);
      else if (column.kind === 'money') row[column.key] = value;
      else if (isDate_(value)) row[column.key] = value.toISOString();
      else row[column.key] = isBlank_(value) ? '' : String(value);
    });
    return row;
  });
}

// Writing ---------------------------------------------------------------------

/** What identifies the rows read, to notice if they move before writing. */
function rowSignature_(rows) {
  return JSON.stringify(
    rows.map(function (row) {
      return [row.rowNumber, row.id, row.date, String(row.amount), row.status, row.emailId];
    }),
  );
}

/** Writes what the engine decided, changing only the cells that differ. */
function writeResults_(book, rows, result) {
  var sheet = requiredSheet_(book, TABS.donations);
  var map = headerMap_(sheet);
  var title = {};
  COLUMNS.forEach(function (column) {
    title[column.key] = column.title;
  });
  var judged = {};
  result.records.forEach(function (record) {
    judged[record.rowNumber] = record;
  });
  rows.forEach(function (row) {
    var record = judged[row.rowNumber];
    var next = record
      ? {
          inTotals: record.counted ? YES : 'No',
          check: record.check,
          checked: record.checked,
          confirmed: record.confirmed,
          id: record.id,
          added: record.added,
        }
      : // An emptied row keeps nothing from before.
        {
          inTotals: '',
          check: '',
          checked: '',
          confirmed: '',
          id: '',
          added: '',
          basis: row.basis === 'Manual' ? '' : row.basis,
        };
    if (record && isBlank_(row.emailId) && isBlank_(row.basis)) next.basis = 'Manual';
    Object.keys(next).forEach(function (key) {
      if (String(row[key] || '') === String(next[key] || '')) return;
      sheet.getRange(row.rowNumber, map[title[key]]).setValue(next[key]);
    });
  });
}

/** Adds a donation row. `values` are by column key. */
function appendDonation_(book, values) {
  var sheet = requiredSheet_(book, TABS.donations);
  var map = headerMap_(sheet);
  var cells = [];
  for (var index = 0; index < sheet.getLastColumn(); index += 1) cells.push('');
  COLUMNS.forEach(function (column) {
    if (values[column.key] === undefined || values[column.key] === null) return;
    cells[map[column.title] - 1] = values[column.key];
  });
  sheet.appendRow(cells);
}

/** A day as the date cell value of this spreadsheet's time zone. */
function dateCell_(book, day) {
  return day ? Utilities.parseDate(day, timeZone_(book), 'yyyy-MM-dd') : '';
}

/** What has been handled before, from the log and from the rows themselves. */
function readKnown_(book, currency) {
  var known = { messages: {}, numbers: {} };
  var log = requiredSheet_(book, TABS.log);
  log
    .getDataRange()
    .getValues()
    .slice(1)
    .forEach(function (row) {
      var source = String(row[0]);
      known.messages[source + ' ' + String(row[1])] = String(row[5]);
      if (!isBlank_(row[2]) && (row[5] === 'added' || row[5] === 'duplicate')) {
        known.numbers[source + ' ' + String(row[2])] = {
          amount: Number(row[3]),
          currency: String(row[4]),
        };
      }
    });
  var sources = {};
  Object.keys(SOURCE_NAMES).forEach(function (key) {
    sources[SOURCE_NAMES[key]] = key;
  });
  // A row written just before a run was interrupted has no log entry yet.
  readDonations_(book).forEach(function (row) {
    if (isBlank_(row.emailId)) return;
    var source = sources[row.source];
    var message = row.emailId.replace(/^m:/, '');
    Object.keys(SOURCE_NAMES).forEach(function (key) {
      var id = key + ' m:' + message;
      if ((source === key || !source) && !known.messages[id]) known.messages[id] = 'added';
    });
    var number = source + ' ' + row.transaction;
    if (!source || isBlank_(row.transaction) || known.numbers[number]) return;
    var original = /^([\d.]+) ([A-Z]{3})$/.exec(row.originalAmount);
    var amount = original ? amountOf_(original[1], original[2]) : amountOf_(row.amount, currency);
    if (!amount.problem) {
      known.numbers[number] = {
        amount: amount.minor,
        currency: original ? original[2] : currency,
      };
    }
  });
  return known;
}

function writeLog_(book, entry) {
  requiredSheet_(book, TABS.log).appendRow([
    entry.source,
    entry.messageId,
    entry.transaction || '',
    entry.amount === undefined ? '' : entry.amount,
    entry.currency || '',
    entry.outcome,
    entry.at,
  ]);
}

function addAttention_(book, entry) {
  var sheet = requiredSheet_(book, TABS.attention);
  var map = headerMap_(sheet);
  var cells = [];
  for (var index = 0; index < sheet.getLastColumn(); index += 1) cells.push('');
  cells[map['Email date'] - 1] = entry.day;
  cells[map.Source - 1] = entry.source;
  cells[map.Problem - 1] = entry.problem;
  cells[map['Email ID'] - 1] = entry.messageId;
  sheet.appendRow(cells);
}

/** Marks an email as dealt with, when a later run could read it. */
function resolveAttention_(book, messageId) {
  var sheet = requiredSheet_(book, TABS.attention);
  var map = headerMap_(sheet);
  var values = sheet.getDataRange().getValues();
  values.forEach(function (row, index) {
    if (index > 0 && String(row[map['Email ID'] - 1]) === messageId) {
      sheet.getRange(index + 1, map.Done).setValue(YES);
    }
  });
}

function openAttention_(book) {
  var sheet = requiredSheet_(book, TABS.attention);
  var map = headerMap_(sheet);
  return sheet
    .getDataRange()
    .getValues()
    .slice(1)
    .filter(function (row) {
      return !isBlank_(row[map['Email ID'] - 1]) && !isYes_(row[map.Done - 1]);
    }).length;
}

function writeStatus_(book, lines) {
  var sheet = requiredSheet_(book, TABS.status);
  sheet.getRange(1, 1, sheet.getMaxRows(), 2).clearContent();
  sheet.getRange(1, 1, lines.length, 2).setValues(lines);
  sheet.getRange(1, 1, lines.length, 1).setFontWeight('bold');
  sheet.getRange(1, 2, lines.length, 1).setWrap(true);
}

// ===== Importer ==============================================================

/**
 * Reads donation notifications from this Gmail account into the spreadsheet. It
 * only reads mail, and keeps no email text and no donor's email address.
 */

var SOURCES = ['paypal', 'cashapp', 'gofundme'];
/** Each run looks back this far again, so late or interrupted mail is not missed. */
var OVERLAP_MS = 48 * 60 * 60 * 1000;
/** Apps Script stops a run after six minutes; this one stops itself first. */
var TIME_LIMIT_MS = 4.5 * 60 * 1000;
var PREVIEW_DAYS = 30;
var PREVIEW_MESSAGES = 20;

function enabledSources_(settings) {
  return SOURCES.filter(function (source) {
    return settings.sources[source] === true;
  });
}

function recipients_(settings) {
  var own = Gmail.Users.getProfile('me').emailAddress;
  return [own]
    .concat(settings.recipients.split(','))
    .map(function (address) {
      return String(address).trim().toLowerCase();
    })
    .filter(Boolean);
}

function context_(settings) {
  return {
    currency: settings.currency,
    campaignSlug: settings.campaignSlug,
    recipients: recipients_(settings),
  };
}

// Gmail -------------------------------------------------------------------------

/** Matching email IDs, oldest first. Gmail leaves out Spam and Trash. */
function listIds_(source, since) {
  var query = PROVIDERS[source].query + ' after:' + Math.floor(since / 1000);
  var ids = [];
  var pageToken;
  do {
    var options = { q: query, maxResults: 500 };
    if (pageToken) options.pageToken = pageToken;
    var page = Gmail.Users.Messages.list('me', options);
    (page.messages || []).forEach(function (message) {
      ids.push(message.id);
    });
    pageToken = page.nextPageToken;
  } while (pageToken);
  return ids.reverse();
}

/** The text of a message part, whichever way Gmail hands over its bytes. */
function partText_(part) {
  var data = part.body && part.body.data;
  if (!data) return null;
  var bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
  var type = headerValues_(part.headers || [], 'Content-Type')[0] || '';
  var charset = /charset="?([A-Za-z0-9_-]+)/i.exec(type);
  return Utilities.newBlob(bytes).getDataAsString(charset ? charset[1] : 'UTF-8');
}

/** The first part of a type that is not an attached file. */
function findPart_(part, type) {
  if (!part) return null;
  if (part.mimeType === type && !part.filename) return partText_(part);
  var parts = part.parts || [];
  for (var index = 0; index < parts.length; index += 1) {
    var found = findPart_(parts[index], type);
    if (found !== null) return found;
  }
  return null;
}

/** One email as { time, item }. The item is null for mail to ignore. */
function readMessage_(source, id, context) {
  var raw = Gmail.Users.Messages.get('me', id, { format: 'full' });
  var time = Number(raw.internalDate);
  var labels = raw.labelIds || [];
  if (
    ['SPAM', 'TRASH', 'DRAFT'].some(function (label) {
      return labels.indexOf(label) >= 0;
    })
  ) {
    return { time: time, item: null };
  }
  var headers = (raw.payload && raw.payload.headers) || [];
  var sent = new Date(headerValues_(headers, 'Date')[0] || '');
  var receivedAt = (isNaN(sent.getTime()) ? new Date(time) : sent).toISOString();
  try {
    var message = {
      id: raw.id,
      receivedAt: receivedAt,
      headers: headers,
      html: findPart_(raw.payload, 'text/html'),
      plain: findPart_(raw.payload, 'text/plain'),
    };
    return { time: time, item: parseMessage_(source, message, context) };
  } catch (error) {
    // One unreadable email must not stop the others.
    return {
      time: time,
      item: { kind: 'attention', messageId: raw.id, receivedAt: receivedAt, reason: 'unreadable' },
    };
  }
}

// Importing -------------------------------------------------------------------

/**
 * Where to start reading. A normal run continues from the last success; the
 * first one starts at the start date, or two days back without one.
 */
function startingPoint_(source, settings, fromStart, now) {
  // A day earlier than the start date, whatever the time zone; each is checked.
  var start = settings.startAt
    ? Date.parse(settings.startAt + 'T00:00:00Z') - 24 * 60 * 60 * 1000
    : null;
  if (fromStart) {
    if (start === null) throw new Error('Enter “Count donations from” under Settings first.');
    return start;
  }
  var cursor = Number(PropertiesService.getScriptProperties().getProperty('cursor:' + source));
  var since = cursor ? cursor - OVERLAP_MS : start !== null ? start : now - OVERLAP_MS;
  return start !== null ? Math.max(since, start) : since;
}

/**
 * Stores what one email became. The row is written before the log, and a row
 * already written is recognised, so an interrupted run can simply be repeated.
 */
function record_(book, source, item, settings, known) {
  var messageId = 'm:' + item.messageId;
  var key = source + ' ' + messageId;
  var before = known.messages[key];
  var day = Utilities.formatDate(new Date(item.receivedAt), timeZone_(book), 'yyyy-MM-dd');
  var decision = decideImport_(source, item, settings, day, known);
  // An email that could not be read before may be read by a corrected script.
  if (before === 'attention' && decision.outcome === 'attention') return 'unchanged';
  var now = new Date().toISOString();
  var entry = { source: source, messageId: messageId, outcome: decision.outcome, at: now };

  if (decision.outcome === 'attention') {
    addAttention_(book, {
      day: day,
      source: SOURCE_NAMES[source],
      problem: ATTENTION_TEXT[decision.reason] || ATTENTION_TEXT.unreadable,
      messageId: messageId,
    });
  } else if (decision.outcome === 'added') {
    var donation = decision.donation;
    appendDonation_(book, {
      date: dateCell_(book, donation.day),
      amount:
        donation.amount === null
          ? ''
          : donation.amount / Math.pow(10, exponent_(settings.currency)),
      status: donation.status,
      donorName: donation.donorName,
      source: donation.source,
      basis: 'Reported',
      requestedName: donation.requestedName,
      importNote: donation.importNote,
      originalAmount: donation.original,
      transaction: donation.transaction,
      emailId: messageId,
      added: now,
      id: Utilities.getUuid(),
    });
    entry.transaction = donation.transaction;
    entry.amount = donation.paid.amount;
    entry.currency = donation.paid.currency;
    if (donation.transaction) {
      known.numbers[source + ' ' + donation.transaction] = {
        amount: donation.paid.amount,
        currency: donation.paid.currency,
      };
    }
  }
  if (before === 'attention' && decision.outcome !== 'attention') {
    resolveAttention_(book, messageId);
  }
  writeLog_(book, entry);
  known.messages[key] = decision.outcome;
  return decision.outcome;
}

function importSource_(book, source, settings, context, known, fromStart, began) {
  var properties = PropertiesService.getScriptProperties();
  var ids = listIds_(source, startingPoint_(source, settings, fromStart, began));
  var totals = {};
  for (var index = 0; index < ids.length; index += 1) {
    var before = known.messages[source + ' m:' + ids[index]];
    // Handled emails are not opened again, except those that could not be read.
    if (before && before !== 'attention') continue;
    var read = readMessage_(source, ids[index], context);
    if (read.item) {
      var outcome = record_(book, source, read.item, settings, known);
      totals[outcome] = (totals[outcome] || 0) + 1;
    }
    if (index < ids.length - 1 && Date.now() - began > TIME_LIMIT_MS) {
      properties.setProperty('cursor:' + source, String(read.time));
      console.log(source + ': more to read. The next run continues.');
      return;
    }
  }
  properties.setProperty('cursor:' + source, String(began));
  properties.setProperty('checked:' + source, new Date(began).toISOString());
  var summary = Object.keys(totals).map(function (result) {
    return totals[result] + ' ' + result;
  });
  console.log(source + ': ' + (summary.join(', ') || 'nothing new'));
}

/** Reads every source that is on, then works out the totals again. */
function importAll_(book, fromStart) {
  var began = Date.now();
  var checked = checkSettings_(readSettings_(book));
  var failures = [];
  if (checked.problems.length > 0) {
    refresh_(book);
    throw new Error('Nothing was imported. Fix Settings: ' + checked.problems.join(' '));
  }
  var settings = checked.settings;
  var sources = enabledSources_(settings);
  if (sources.length > 0) {
    var context = context_(settings);
    var known = readKnown_(book, settings.currency);
    sources.forEach(function (source) {
      try {
        importSource_(book, source, settings, context, known, fromStart, began);
      } catch (error) {
        failures.push(SOURCE_NAMES[source] + ': ' + error.message);
      }
    });
  }
  PropertiesService.getScriptProperties().setProperty(
    'failures',
    failures.length ? new Date().toISOString() + ' ' + failures.join(' ') : '',
  );
  refresh_(book);
  // Failing the run makes Google email you about it.
  if (failures.length) throw new Error('Import failed. ' + failures.join(' '));
}

/** Recent notifications as lines of text, without names. Changes nothing. */
function previewLines_(settings) {
  var context = context_(settings);
  var since = Date.now() - PREVIEW_DAYS * 24 * 60 * 60 * 1000;
  var lines = [];
  enabledSources_(settings).forEach(function (source) {
    var ids = listIds_(source, since).slice(-PREVIEW_MESSAGES);
    lines.push(SOURCE_NAMES[source] + ': ' + ids.length + ' recent email(s)');
    ids.forEach(function (id) {
      var read = readMessage_(source, id, context);
      if (!read.item) return;
      var item = read.item;
      lines.push(
        '  ' +
          item.receivedAt.slice(0, 10) +
          '  ' +
          (item.kind === 'attention'
            ? 'needs attention: ' + (ATTENTION_TEXT[item.reason] || item.reason)
            : item.amount +
              ' ' +
              item.currency +
              (item.requestedName ? ', asks for a name to be shown' : '')),
      );
    });
  });
  return lines;
}

// ===== Public ================================================================

/**
 * The only part visitors reach. A web app request runs doGet and nothing else.
 *
 * doGet reads one stored value, the public totals worked out beforehand, and
 * answers with it. It reads no email and no spreadsheet, ignores everything a
 * visitor sends, and changes nothing. There is no doPost.
 */

var PUBLIC_KEY = 'public';
var CACHE_SECONDS = 600;
/** After this long without a successful check, newer donations may be missing. */
var STALE_AFTER_MS = 2 * 60 * 60 * 1000;

function doGet() {
  var body;
  try {
    var stored = readPublished_();
    body = stored ? answer_(JSON.parse(stored), Date.now()) : { error: 'not-ready' };
  } catch (error) {
    // Details could quote stored values, so none are sent.
    body = { error: 'unavailable' };
  }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function readPublished_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(PUBLIC_KEY);
  if (cached) return cached;
  var stored = PropertiesService.getScriptProperties().getProperty(PUBLIC_KEY);
  if (stored) cache.put(PUBLIC_KEY, stored, CACHE_SECONDS);
  return stored;
}

/**
 * The answer, built field by field. `record` is { totals, changedAt, sources,
 * checked }.
 */
function answer_(record, now) {
  var totals = record.totals;
  var updatedAt = record.changedAt || null;
  var delayed = false;
  if (record.sources.length > 0) {
    // The source checked longest ago, so one that stopped is not hidden.
    var times = record.sources.map(function (source) {
      return record.checked[source] || null;
    });
    updatedAt = times.indexOf(null) < 0 ? times.slice().sort()[0] : null;
    delayed = updatedAt === null || now - Date.parse(updatedAt) > STALE_AFTER_MS;
  }
  return {
    currency: totals.currency,
    raisedMinor: totals.raisedMinor,
    donationCount: totals.donationCount,
    recent: totals.recent.map(function (donation) {
      return {
        name: donation.name,
        amountMinor: donation.amountMinor,
        date: donation.date,
      };
    }),
    updatedAt: updatedAt,
    mayBeDelayed: delayed,
  };
}

/** Stores new public totals, replacing any copy held for visitors. */
function publish_(totals, sources, now) {
  var properties = PropertiesService.getScriptProperties();
  var before = null;
  try {
    before = JSON.parse(properties.getProperty(PUBLIC_KEY));
  } catch (error) {
    before = null;
  }
  var checked = {};
  sources.forEach(function (source) {
    var at = properties.getProperty('checked:' + source);
    if (at) checked[source] = at;
  });
  var unchanged = before && JSON.stringify(before.totals) === JSON.stringify(totals);
  var record = JSON.stringify({
    totals: totals,
    changedAt: unchanged ? before.changedAt : now,
    sources: sources,
    checked: checked,
  });
  var cache = CacheService.getScriptCache();
  // Removed first, so a withdrawn name cannot linger if storing the copy fails.
  cache.remove(PUBLIC_KEY);
  properties.setProperty(PUBLIC_KEY, record);
  cache.put(PUBLIC_KEY, record, CACHE_SECONDS);
}

/**
 * While the settings cannot be read, the last totals stay but every name is
 * withdrawn, so that revoking a name never waits for a setting to be fixed.
 */
function withdrawNames_() {
  var stored = PropertiesService.getScriptProperties().getProperty(PUBLIC_KEY);
  if (!stored) return;
  var record = JSON.parse(stored);
  record.totals.recent = record.totals.recent.map(function (donation) {
    return { name: null, amountMinor: donation.amountMinor, date: donation.date };
  });
  var cache = CacheService.getScriptCache();
  cache.remove(PUBLIC_KEY);
  PropertiesService.getScriptProperties().setProperty(PUBLIC_KEY, JSON.stringify(record));
}

// ===== Menu ==================================================================

/**
 * What you run, from the "Donation page" menu in the spreadsheet, and what runs
 * by itself: imports every 15 minutes, and new totals after each change you make.
 */

var EVERY_MINUTES = 15;
var HANDLERS = ['runImport', 'onSheetEdit', 'onSheetChange'];
/** How long a change waits for an import that is running. */
var EDIT_WAIT_MS = 25000;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Donation page')
    .addItem('Set up or repair', 'setUp')
    .addItem('Preview recent emails', 'previewImport')
    .addItem('Import now', 'importNow')
    .addItem('Import everything since the start date', 'backfill')
    .addItem('Update page totals now', 'updateTotals')
    .addItem('Bring in earlier records', 'bringInRecords')
    .addSeparator()
    .addItem('Turn off automatic imports', 'turnOffImports')
    .addToUi();
}

/** Shows a message, or writes it to the log when no window is open. */
function say_(message) {
  console.log(message);
  try {
    SpreadsheetApp.getUi().alert(message);
  } catch (error) {
    // Run from the editor or a trigger: the log has it.
  }
}

/** Runs one thing at a time, so two runs never write over each other. */
function withLock_(wait, work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(wait)) {
    console.log('Another run is still working. Nothing was done.');
    return false;
  }
  try {
    work();
  } finally {
    lock.releaseLock();
  }
  return true;
}

// Totals ------------------------------------------------------------------------

function statusLines_(checked, result, totals, attention) {
  var properties = PropertiesService.getScriptProperties();
  var settings = checked.settings;
  var lines = [['Donation page status', 'Worked out ' + new Date().toISOString()]];
  if (checked.problems.length > 0) {
    lines.push([
      'Fix these under Settings',
      checked.problems.join(' ') + ' Until then your page keeps its last totals, without names.',
    ]);
    return lines;
  }
  var sources = enabledSources_(settings);
  if (sources.length === 0) lines.push(['Automatic imports', 'No source is turned on.']);
  sources.forEach(function (source) {
    lines.push([
      'Last successful check: ' + SOURCE_NAMES[source],
      properties.getProperty('checked:' + source) || 'Not yet',
    ]);
  });
  var failures = properties.getProperty('failures');
  if (failures) lines.push(['The last import failed', failures]);
  lines.push(['Donations waiting for you', String(result.waiting)]);
  lines.push(['Possible repeats held back', String(result.held)]);
  lines.push(['Rows with something to correct', String(result.invalid)]);
  lines.push(['Emails needing attention', String(attention)]);
  lines.push([
    'Amount raised on your page',
    decimal_(totals.raisedMinor, totals.currency) + ' ' + totals.currency,
  ]);
  lines.push([
    'Number of donations on your page',
    totals.donationCount === null ? 'Not shown' : String(totals.donationCount),
  ]);
  lines.push([
    'Recent donations sent',
    totals.recent.length +
      ' (' +
      totals.recent.filter(function (donation) {
        return donation.name !== null;
      }).length +
      ' with a name)',
  ]);
  checked.notes.forEach(function (note) {
    lines.push(['Note', note]);
  });
  return lines;
}

/**
 * Judges every row, writes the findings beside them, and publishes the totals.
 * Call it only while holding the lock.
 */
function refresh_(book) {
  var checked = checkSettings_(readSettings_(book));
  if (checked.problems.length > 0) {
    withdrawNames_();
    writeStatus_(book, statusLines_(checked));
    return null;
  }
  var settings = checked.settings;
  var zone = timeZone_(book);
  var today = Utilities.formatDate(new Date(), zone, 'yyyy-MM-dd');
  var rows;
  var result;
  // Judged again if you moved or changed rows while it was working.
  for (var attempt = 0; attempt < 3; attempt += 1) {
    rows = readDonations_(book);
    result = evaluate_(rows, settings, today, new Date().toISOString(), function () {
      return Utilities.getUuid();
    });
    if (rowSignature_(rows) === rowSignature_(readDonations_(book))) break;
    result = null;
  }
  if (!result) return null;
  writeResults_(book, rows, result);
  var totals = publicTotals_(result, settings);
  publish_(totals, enabledSources_(settings), new Date().toISOString());
  writeStatus_(book, statusLines_(checked, result, totals, openAttention_(book)));
  return { result: result, totals: totals, settings: settings };
}

/** Runs after you edit a cell. */
function onSheetEdit() {
  withLock_(EDIT_WAIT_MS, function () {
    refresh_(SpreadsheetApp.getActive());
  });
}

/** Runs after rows or columns are added or removed. Cell edits are handled above. */
function onSheetChange(event) {
  if (event && event.changeType === 'EDIT') return;
  onSheetEdit();
}

// Menu ----------------------------------------------------------------------

function removeTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (HANDLERS.indexOf(trigger.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(trigger);
  });
}

/** Creates the tabs and starts the schedule. Safe to run again. */
function setUp() {
  // Google lets people grant only some permissions; every one is needed.
  if (ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var book = SpreadsheetApp.getActive();
  var done = withLock_(EDIT_WAIT_MS, function () {
    setUpSheets_(book);
    removeTriggers_();
    ScriptApp.newTrigger('runImport').timeBased().everyMinutes(EVERY_MINUTES).create();
    ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(book).onEdit().create();
    ScriptApp.newTrigger('onSheetChange').forSpreadsheet(book).onChange().create();
    refresh_(book);
  });
  say_(
    done
      ? 'Ready. Fill in the Settings tab. Your records are in Donations; the Status tab shows what your page will say. Nothing already in the sheet was replaced.'
      : 'An import is running. Try again in a few minutes.',
  );
}

/** The schedule runs this. */
function runImport() {
  withLock_(1000, function () {
    importAll_(SpreadsheetApp.getActive(), false);
  });
}

function importFromMenu_(fromStart) {
  var message = 'Imported. See the Donations, Needs attention and Status tabs.';
  try {
    var done = withLock_(1000, function () {
      importAll_(SpreadsheetApp.getActive(), fromStart);
    });
    if (!done) message = 'Another run is working. Try again in a few minutes.';
  } catch (error) {
    message = error.message;
  }
  say_(message);
}

function importNow() {
  importFromMenu_(false);
}

/** Reads again from your start date. Donations already recorded are not repeated. */
function backfill() {
  importFromMenu_(true);
}

function updateTotals() {
  var outcome = null;
  withLock_(EDIT_WAIT_MS, function () {
    outcome = refresh_(SpreadsheetApp.getActive());
  });
  say_(
    outcome
      ? 'Your page totals are up to date. See the Status tab.'
      : 'The totals were not updated. See the Status tab.',
  );
}

/** Shows what recent emails would become. Changes nothing. */
function previewImport() {
  var checked = checkSettings_(readSettings_(SpreadsheetApp.getActive()));
  if (checked.problems.length > 0) {
    say_('Fix Settings first: ' + checked.problems.join(' '));
    return;
  }
  var lines = previewLines_(checked.settings);
  say_((lines.join('\n') || 'No source is turned on.') + '\n\nNothing was changed.');
}

function turnOffImports() {
  var book = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'runImport') ScriptApp.deleteTrigger(trigger);
  });
  say_(
    'Automatic imports are off. Your records stay in ' +
      book.getName() +
      '. Changes you make still update your page. “Set up or repair” turns imports on again.',
  );
}

// Earlier records -------------------------------------------------------------

/** The rows to add, judged so that they give the totals the page shows now. */
function transferRows_(transfer, settings, today, now) {
  var scale = Math.pow(10, exponent_(settings.currency));
  var rows = transfer.records.map(function (record, index) {
    return {
      rowNumber: index + 2,
      date: record.day || '',
      amount: record.minor / scale,
      status: record.included ? STATUS.included : STATUS.counted,
      checked: '',
      confirmed: '',
      refunded: '',
      publicName: record.name,
      showName: record.name && transfer.showNames ? YES : '',
      donorName: record.name,
      source: 'Other',
      basis: 'Manual',
      note: 'Brought in from the setup page',
      emailId: '',
      transaction: '',
      // Listed newest first on the page, so the first is the latest added.
      added: new Date(now - index).toISOString(),
      id: 'brought-in-' + (index + 1),
    };
  });
  var judge = function () {
    return evaluate_(rows, settings, today, new Date(now).toISOString(), function () {
      return Utilities.getUuid();
    });
  };
  var first = judge();
  var flagged = 0;
  // The page counts these now, so they are marked as checked.
  first.records.forEach(function (record, index) {
    if (!record.held) return;
    rows[index].checked = YES;
    flagged += 1;
  });
  var result = judge();
  result.records.forEach(function (record, index) {
    rows[index].checked = record.checked;
    rows[index].confirmed = record.confirmed;
  });
  return { rows: rows, result: result, flagged: flagged };
}

/**
 * Reads and checks everything, changing nothing. Returns { problem }, or what
 * would be added and the question to ask about it.
 */
function prepareTransfer_(book) {
  var checked = checkSettings_(readSettings_(book));
  if (checked.problems.length > 0) {
    return { problem: 'Fix Settings first: ' + checked.problems.join(' ') };
  }
  var settings = checked.settings;
  var present = readDonations_(book).filter(function (row) {
    return !isEmptyRow_(row);
  });
  if (present.length > 0 || settings.opening !== null) {
    return {
      problem:
        'Nothing was changed. Earlier records can only be brought into an empty sheet: this one already has donations or an opening balance.',
    };
  }
  var sheet = requiredSheet_(book, TABS.transfer);
  var last = Math.max(sheet.getLastRow(), 3);
  var text = sheet
    .getRange(3, 1, last - 2, 1)
    .getValues()
    .map(function (row) {
      return String(row[0]);
    })
    .join('');
  if (!text.trim()) {
    return { problem: 'Paste the copied text into cell A3 of the Transfer tab first.' };
  }
  var transfer = readTransfer_(text, settings);
  if (transfer.problem) return { problem: 'Nothing was changed. ' + transfer.problem };

  settings.opening = transfer.opening && {
    day: transfer.opening.day,
    minor: transfer.opening.minor || 0,
    count: transfer.opening.count,
  };
  var today = Utilities.formatDate(new Date(), timeZone_(book), 'yyyy-MM-dd');
  var prepared = transferRows_(transfer, settings, today, Date.now());
  var totals = prepared.result.totals;
  var expected = transfer.expected;
  var sameCount =
    totals.donationCount === expected.donationCount ||
    (expected.donationCount === null && totals.donationCount === 0);
  if (totals.raisedMinor !== expected.raisedMinor || !sameCount || prepared.result.invalid > 0) {
    return {
      problem:
        'Nothing was changed. The totals would not match your page. Copy the records again from the setup page, and report this if it happens twice.',
    };
  }
  var names = transfer.records.filter(function (record) {
    return record.name;
  }).length;
  var included = transfer.records.filter(function (record) {
    return record.included;
  }).length;
  var preview = [
    'This adds ' +
      transfer.records.length +
      ' donation row(s), ' +
      included +
      ' of them inside the opening balance.',
    '',
    'Amount raised: ' + decimal_(totals.raisedMinor, settings.currency) + ' ' + settings.currency,
    'Number of donations: ' +
      (expected.donationCount === null ? 'not shown' : totals.donationCount),
    'These match your page now.',
    '',
    prepared.flagged > 0
      ? prepared.flagged +
        ' may be a repeat. Your page counts every one now, so each is marked as checked: review them afterwards.'
      : '',
    names > 0
      ? names +
        ' have a name. Names reach your page only when “Send donor names” is Yes under Settings.'
      : '',
    '',
    'Add them now?',
  ].join('\n');
  return {
    transfer: transfer,
    rows: prepared.rows,
    expected: expected,
    settings: settings,
    preview: preview,
    // Everything the answer was about, to notice a change made meanwhile.
    basis: JSON.stringify([text, settings.currency]),
  };
}

/** Adds what was prepared. Call it only while holding the lock. */
function writeTransfer_(book, ready) {
  var transfer = ready.transfer;
  var settings = ready.settings;
  var expected = ready.expected;
  var sheet = requiredSheet_(book, TABS.transfer);
  if (ready.rows.length > 0) {
    var donations = requiredSheet_(book, TABS.donations);
    var map = headerMap_(donations);
    var width = donations.getLastColumn();
    var values = ready.rows.map(function (row) {
      var cells = [];
      for (var index = 0; index < width; index += 1) cells.push('');
      COLUMNS.forEach(function (column) {
        if (row[column.key] === undefined) return;
        cells[map[column.title] - 1] =
          column.key === 'date' ? dateCell_(book, row.date) : row[column.key];
      });
      return cells;
    });
    var needed = values.length + 1 - donations.getMaxRows();
    if (needed > 0) donations.insertRowsAfter(donations.getMaxRows(), needed);
    // One write, so the rows arrive together or not at all.
    donations.getRange(2, 1, values.length, width).setValues(values);
  }
  if (transfer.opening) {
    setSetting_(book, 'openingDay', dateCell_(book, transfer.opening.day));
    setSetting_(
      book,
      'openingAmount',
      transfer.opening.minor === null
        ? ''
        : transfer.opening.minor / Math.pow(10, exponent_(settings.currency)),
    );
    setSetting_(
      book,
      'openingCount',
      transfer.opening.count === null ? '' : transfer.opening.count,
    );
  }
  var done = refresh_(book);
  if (!done || done.result.totals.raisedMinor !== expected.raisedMinor) {
    return 'The records were added, but the totals differ from your page. Check the Status tab before publishing.';
  }
  sheet.getRange(2, 1).setValue('Brought in on ' + new Date().toISOString() + '.');
  return 'Done. Your records are in the Donations tab, with the same totals as your page.';
}

function setSetting_(book, key, value) {
  var sheet = requiredSheet_(book, TABS.settings);
  var title = SETTINGS.filter(function (setting) {
    return setting.key === key;
  })[0].title;
  sheet
    .getDataRange()
    .getValues()
    .forEach(function (row, index) {
      if (String(row[0]).trim() === title) sheet.getRange(index + 1, 2).setValue(value);
    });
}

/**
 * Adds the records copied from the setup page, once, after showing the totals.
 * Google releases the lock while a question is open, so everything is read and
 * checked again after the answer.
 */
function bringInRecords() {
  var book = SpreadsheetApp.getActive();
  var busy = 'An import is running. Nothing was changed. Try again in a few minutes.';
  var first = null;
  withLock_(EDIT_WAIT_MS, function () {
    first = prepareTransfer_(book);
  });
  if (!first || first.problem) {
    say_(first ? first.problem : busy);
    return;
  }
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Bring in earlier records', first.preview, ui.ButtonSet.YES_NO) !== ui.Button.YES) {
    say_('Nothing was changed.');
    return;
  }
  var message = busy;
  withLock_(EDIT_WAIT_MS, function () {
    var again = prepareTransfer_(book);
    if (again.problem) message = again.problem;
    else if (again.basis !== first.basis) {
      message = 'The sheet changed while the question was open. Nothing was added. Try again.';
    } else message = writeTransfer_(book, again);
  });
  say_(message);
}
