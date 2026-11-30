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
