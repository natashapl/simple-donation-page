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
