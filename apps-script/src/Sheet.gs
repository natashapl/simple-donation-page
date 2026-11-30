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
