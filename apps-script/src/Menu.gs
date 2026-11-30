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
