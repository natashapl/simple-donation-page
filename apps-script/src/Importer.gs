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
